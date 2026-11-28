# Serviço de explicações IA

`ai/service.py` liga contexto, cliente LLM e validação de domínio. A rota
`POST /api/v1/ai/explain` publica essa operação; veja o [contrato HTTP](ai-http.md).
Não há persistência de conversas. Contrato na
[ADR-0011](adr/0011-contrato-evidencias-ia.md), configuração do provedor no
[guia do cliente](ai-client.md) e regras na [validação IA](ai-validation.md).

## Fluxo

1. `explain_for_account(session, user_id, request)` autoriza a conta com
   `finance.service.get_account_for_user`. Conta inexistente ou alheia gera o
   mesmo `ACCOUNT_NOT_FOUND`, antes de consultar contexto ou chamar o LLM.
2. Define `as_of` pelo relógio do servidor, em UTC, e monta o contexto usando
   somente o service público de Finance. Não importa models/repository de Finance.
3. `explain_with_context(request, context)` revalida o contexto e confere a conta.
   Monta `LLMRequest` com pergunta, contexto tipado e histórico opcional e seleciona
   evidências inteiras para respeitar o teto de 64.000 bytes UTF-8 do prompt real.
4. Executa o cliente uma vez. Timeout, tentativas e fallback pertencem ao cliente;
   o serviço não repete uma resposta inválida nem tenta corrigir seu texto.
5. `build_explain_response` valida a saída contra um snapshot original separado
   daquele enviado ao cliente. A resposta inclui evidências originais citadas e
   limitações do servidor; não inclui provedor/modelo.

`explain_with_context` recebe contexto **já autorizado pelo chamador** e não
consulta o banco. É a entrada para testes sintéticos e integração interna. O
router usa `explain_for_account`, obtém `user_id` da dependência da
API e aceita apenas `ExplainRequest`, nunca contexto ou produtor do navegador.

O serviço só lê e não faz commit/rollback da sessão recebida. O chamador controla
o ciclo da sessão. Erros do cliente e do domínio propagam sem expor uma resposta
rejeitada; seu mapeamento para HTTP está no router IA e no [contrato](ai-http.md).

## Modo de reserva OpenRouter

Uma resposta válida do OpenRouter mantém seu conteúdo e recebe um aviso em
`limitations`: modo de reserva, confira evidências e limitações antes de decidir.
Não indicamos que o modelo é menor: `openrouter/free` pode selecionar modelos distintos.

Se a resposta desse provedor falhar no schema ou na validação de domínio, descartamos
integralmente texto, limitações e IDs produzidos pelo modelo. Sem nova chamada ao LLM,
o servidor retorna uma mensagem fixa, no idioma solicitado, e uma amostra das primeiras
três evidências do snapshot efetivamente enviado, incluindo dependências de cálculos.
As fichas existentes mostram valores exatos, período, natureza observada/projetada e
origem. A resposta declara incerteza alta e que a amostra não responde integralmente
à pergunta. Não é uma interpretação da IA nem uma seleção por relevância semântica.
Limitações temporais e de omissão do contexto continuam presentes.

A amostra passa por `build_explain_response`, sem relaxar as regras da ADR-0011.
Falhas de contexto, autorização, transporte e configuração mantêm seu tratamento;
respostas inválidas de outros provedores continuam sendo rejeitadas. Na cadeia do
cliente, um erro de schema ainda permite tentar a próxima reserva habilitada antes
dessa recuperação; ela não altera a ordem nem acrescenta tentativas. Os logs registram
provedor/fase e classe de erro, sem texto rejeitado, prompt ou IDs. O contrato HTTP
permanece o mesmo; a interface já exibe evidências e limitações.

## Contexto Finance disponível

- Saldo de referência: valor, data e identificação real da conta, com
  `basis="reference"`. Não é saldo realizado, lucro ou projeção.
- Até vinte movimentações recentes, na ordenação do service Finance, até a data
  de negócio do corte em `America/Sao_Paulo`. O contexto identifica transação,
  lote, valor com sinal, data e instante da versão consultada.
- O recorte registra limitação quando não contém todas as movimentações. Não é
  um resumo do período nem base para o modelo calcular totais ou percentuais.
- Nomes da conta e descrições livres do extrato não entram nesse contexto. O
  rótulo de cada movimentação traz só a categoria e os sinais recorrente/atípica.
- Valores incompatíveis com os inteiros seguros da IA são omitidos com limitação,
  sem arredondamento, conversão para string ou substituição por zero.
- Versões atualizadas depois do corte e datas de negócio futuras são omitidas
  com limitação. A consulta é do estado corrente; não implementa replay histórico.

### Cálculos Finance como evidência

Quando a conta tem lote de importação concluído até o corte, o serviço anexa
resultados já calculados pelos services públicos do Finance. O LLM só cita os
IDs; nenhum total, diferença ou percentual é produzido por ele. Cada item usa
`source.kind="calculation"`, `module="finance"`, `method_version="adr-0010"` e
aponta os lotes concluídos em `input_scope.import_batch_ids`.

| Evidência | `basis` | Origem |
| --- | --- | --- |
| `finance_realized_balance` | observed | `get_summary` da conta |
| `month_income`, `month_expenses`, `month_net` | observed | Resumo do mês corrente até hoje |
| `month_cat_<categoria>` (até 8) | observed | Totais por categoria do mês corrente |
| `prev_month_expenses`, `prev_cat_<categoria>` (até 8) | observed | Mês anterior fechado, para comparação |
| `budget_limit_`, `budget_spent_`, `budget_status_<categoria>` | reference / observed | `get_account_budget_report`, consumo desta conta |
| `budget_daily_allowance` | reference | Limite diário já calculado por `get_account_budget_report`; não é saldo disponível nem premissa da projeção |
| `projection_end_balance`, `projection_min_balance` | projected | `get_projection` de 30 dias, dia único futuro |
| `projection_variable_daily` | projected | Premissa de gasto variável da projeção |

Regras de corte:

- Sem lote concluído até o corte, os cálculos são omitidos com limitação.
- Os services do Finance leem o estado corrente. Se qualquer transação, lote ou
  teto de orçamento mudou depois do corte (`get_last_change_at`), todos os
  cálculos são omitidos com limitação. Exclusão de teto não deixa rastro.
- O orçamento entra com no máximo 8 categorias, priorizando estourado, depois
  atenção e maior gasto; o corte é declarado como limitação.
- O limite diário considera todos os tetos e o consumo desta conta, mesmo quando
  os detalhes de categorias foram reduzidos. Usa centavos inteiros do Finance,
  sem nova divisão pela IA. Zero é evidência válida; `None` vira limitação de
  indisponibilidade, sem inventar um valor.
- Só `BALANCE_UNAVAILABLE` na projeção vira limitação; outros erros propagam.
- Se a data de negócio do Finance (`DEMO_TODAY` ou relógio) for posterior à
  data do corte, todos os cálculos são omitidos: seria antecipar dados.
- Com `DEMO_TODAY` anterior ao corte, só dias da projeção posteriores à data do
  corte entram como `projected`, porque o contrato exige período futuro.

Alpha entra pelos services públicos `alpha.service.get_radar(as_of)`,
`alpha.forecast_service.get_forecasts` e `alpha.news_service.get_weekly_report(as_of)`:
o estudo de oscilação da soja (`soy_*`), o último ponto publicado de cada série
do radar (`alpha_signal`, `DecimalValue` com `%` ou `mm`, procedência da fonte e
`published_at`), as previsões coletadas do perfil (`forecast_*`) e as manchetes
da semana (`news_*`) entram antes de completar o teto de 100 itens com exemplos
de movimentações e com o penúltimo ponto histórico do radar. Com evidências Alpha, uma limitação lembra que indicador e gasto juntos não
demonstram causa; sem coletas até o corte, a ausência vira limitação. Saldo zero
informado é evidência válida; ausência de dados não significa zero. Sem nenhuma
evidência elegível, o serviço retorna uma mensagem determinística de
insuficiência, com incerteza alta e limitações, sem chamar o provedor.

### Seleção por tamanho

O teto de cem evidências não garante que o prompt caiba em 64.000 bytes. O serviço
confere a mesma serialização usada pelo cliente, incluindo pergunta, histórico,
metadados, limitações temporais e `display_value`. Se exceder, remove primeiro
mensagens antigas de histórico; depois, evidências inteiras. Exemplos de transações
saem antes dos totais por categoria/status de orçamento, seguidos por Alpha; os
demais resultados financeiros têm precedência. Empates removem os últimos itens
da ordem de montagem. Uma dependência só pode sair depois dos cálculos que a usam.

Nenhum texto, valor, URL ou metadado é cortado. Os avisos existentes e temporais
são preservados e a omissão vira limitação explícita. O snapshot de validação
contém exatamente as evidências enviadas: um ID omitido não pode ser citado na
resposta. Se nenhuma evidência couber, retorna insuficiência sem LLM; se nem
pergunta/avisos couberem, falha antes da rede. O cliente isolado mantém a rejeição
de prompts grandes, protegendo também outros chamadores.

## Substituição nos testes e evolução

As dependências são funções internas, passadas por argumento:

| Argumento | Contrato |
| --- | --- |
| `client` | Recebe `LLMRequest` e retorna `LLMPayload` ou seu subtipo `LLMResponse` |
| `context_provider` | Recebe o `as_of` do servidor e retorna `EvidenceContext` tipado |
| `clock` | Retorna um instante com fuso; padrão é o relógio UTC |

`context_provider` substitui a montagem padrão, sem contornar a autorização. Deve
respeitar a conta, o corte recebido e um `built_at` já alcançado pelo relógio do
servidor. Pode capturar dependências em uma função/closure; não é um parâmetro
HTTP. Novos produtores devem consultar os services públicos (Finance, Alpha),
preservar a procedência e atualizar as limitações.

Um exemplo sem banco, chave ou chamada externa:

```python
from datetime import UTC, datetime

from valyra.ai.schemas import EvidenceContext, ExplainRequest
from valyra.ai.service import explain_with_context

now = datetime.now(UTC)
request = ExplainRequest(
    question="Quais informações estão disponíveis?",
    account_id="00000000-0000-0000-0000-000000000101",
)
context = EvidenceContext(
    account_id=request.account_id,
    as_of=now,
    built_at=now,
    limitations=["Exemplo sintético sem dados financeiros."],
)
response = explain_with_context(request, context)
assert response.evidences == []
assert response.uncertainty == "alta"
```

`tests/ai/test_service.py` usa contexto sintético e cliente simulado, sem banco.
`tests/db/test_ai_service.py` verifica a ligação ao Finance real e autorização em
PostgreSQL dedicado, com LLM simulado. Execute `make test-ai` para testes isolados
ou `make test` com `TEST_DATABASE_URL` dedicado para incluir a integração.

A validação lexical não comprova causalidade ou associação semântica entre frase
e métrica. Os limites e exemplos de avaliação permanecem em
[ai-validation.md](ai-validation.md).

### Estudo de oscilação da soja (ADR-0017)

O radar fornece `soy_volatility_ridge_v1`: M0 usa mercado e M1 acrescenta o módulo
absoluto da anomalia hídrica de Sorriso-MT, para a oscilação de cinco pregões de
SLCE3. O domínio usa Decimal, Ridge com intercepto livre e lambda=1, avaliação
walk-forward com treino expansivo e purge gap de cinco pregões. Retornos e revisões
posteriores ao instante de cada feature não reescrevem seu passado. A carga
histórica traz publicações estimadas e não constitui um backtest ao vivo.

Com dados suficientes, IA recebe `alpha.volatility.slce3.m1_5d` e `m0_5d` em `%`,
mais `mae_m1` e `mae_m0` em `pp`, como cálculos Alpha com UUIDs reais dos sinais de
entrada. As projeções têm período futuro no corte do servidor e são omitidas
quando a referência estiver defasada além do horizonte. MAEs continuam observados.
Sem histórico suficiente há limitação explícita, sem estimativa zero. O modelo não
usa manchetes como regressoras e não estima direção ou probabilidade de retorno.
M1 com MAE igual ou pior que M0 é reportado com limitação, sem esconder o resultado.
