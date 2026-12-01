<div align="center">

<img src="apps/web/public/favicon.svg" alt="Logo da Valyra" width="72" />

# Valyra

**Inteligência financeira para planejar o orçamento e compreender o contexto dos investimentos.**

*Financial intelligence to plan your budget and understand the context behind your investments.*

[**Abrir o app**](https://valyra-landing.vercel.app/#/app) · [**Apresentação**](https://valyra-landing.vercel.app/) · [**Vídeo pitch**](https://drive.google.com/file/d/11qx38ZE4kUwMe1E5rOfpJs75LrWBUit9/view?usp=sharing) · [**English**](#english-summary) · [API `/health`](https://valyra-api.onrender.com/health)

`Hack Brasil 2026` · `Trilha 5: Pagamentos & finanças` · `Equipe UaiScript`

</div>

![Central da Valyra no perfil Investidor: saldo realizado, previsão de 30 dias, orçamento do mês, projeção semanal e radar de sinais](docs/assets/readme/central.jpg)

## Vídeo pitch

> 🎬 **Assista ao pitch (até 3 minutos):** _link a ser publicado_

O vídeo segue o roteiro de [docs/demo.md](docs/demo.md#roteiro-enxuto-de-vídeo-pitch-até-3-minutos--perfis-previsões-soja-e-ia): problema, abertura por perfil, cálculo determinístico, previsões e estudo da soja, Valyra AI com evidências e modo bilíngue.

## O problema

Quem vive com o orçamento apertado olha o extrato de um lado e as notícias do outro, sem saber o que de fato mexe no próprio bolso. Selic, inflação, dólar e clima no campo chegam como manchete solta; o aperto no caixa chega como surpresa no fim do mês.

**Camila**, 29 anos, CLT em Belo Horizonte: o salário acaba antes do mês. Ela não precisa de mais um app de gastos: precisa saber **quanto ainda cabe por dia**, **quando o saldo vai apertar** e **o que na economia pode pesar** no que ela paga e no que ela guarda.

## A solução: duas camadas que conversam

A Valyra junta o orçamento pessoal (**micro**) com o contexto econômico (**macro**) e explica a ligação entre os dois com evidências, sem inventar causa.

| Camada | O que entrega |
| --- | --- |
| **Planejamento do orçamento** | Importação CSV idempotente, categorização, recorrências e gastos atípicos, orçamento por categoria com **limite diário restante**, projeção de caixa em velas (dia/semana/mês) e alertas de pressão de caixa antes do aperto chegar. |
| **Alternative Alpha (contexto econômico)** | Radar com Banco Central, B3 e clima; **Previsões por Perfil** com 1.000 cenários simulados, faixas de 80%/95% e teste com o passado; **Estudo da cadeia da soja** (clima em Sorriso-MT × `SLCE3`); e **Relatório semanal de notícias** que liga cada manchete pública às categorias do orçamento que ela pode afetar. |
| **Valyra AI** | Chat lateral (`Ctrl+K`) e tela cheia que explicam números já calculados citando apenas IDs de evidências reais, com fonte, data e limitações. Sem recomendação de compra ou venda. |

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/previsoes.jpg" alt="Previsões por perfil: gráfico em leque com cenário central, faixas de 80% e 95% e a visão da Valyra separada dos dados" /><br /><sub><b>Previsões por perfil:</b> leque de cenários, chance verificável e teste com o passado; a visão da Valyra fica separada dos dados.</sub></td>
<td width="50%"><img src="docs/assets/readme/relatorio-semanal.jpg" alt="Relatório da semana: manchetes de fontes públicas agrupadas por tema e ligadas ao orçamento do mês" /><br /><sub><b>Relatório da semana:</b> manchetes públicas por tema, cada uma ligada à categoria do orçamento que ela toca, com fonte e data.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/assets/readme/valyra-ai.jpg" alt="Chat da Valyra AI explicando o saldo previsto negativo com a evidência citada e a limitação declarada" /><br /><sub><b>Valyra AI:</b> explica por que o saldo previsto fica negativo, citando a evidência calculada e declarando a incerteza e as limitações.</sub></td>
</tr>
</table>

## A calculadora e o narrador

Na Valyra, **nenhum número é calculado ou inventado por um modelo de linguagem**.

1. **A calculadora (código determinístico e auditável):** o backend calcula saldos, recorrências, anomalias, limite diário e projeção de caixa em **centavos inteiros** ([ADR-0009](docs/adr/0009-dinheiro-em-centavos.md), [ADR-0010](docs/adr/0010-calculos-finance.md)), simula **1.000 cenários com semente fixa** nas previsões econômicas por perfil ([ADR-0016](docs/adr/0016-previsoes-por-perfil.md)) e ajusta por regressão **Ridge em forma fechada** o estudo de oscilação da cadeia da soja ([ADR-0017](docs/adr/0017-modelo-oscilacao-soja.md)).
2. **O narrador (Valyra AI):** recebe contexto tipado montado só no servidor, cita apenas IDs de evidências existentes e passa por validação de números, datas, moedas e unidades antes de qualquer resposta ([ADR-0011](docs/adr/0011-contrato-evidencias-ia.md), [ai-validation.md](docs/ai-validation.md)).

É como um laudo médico: o laboratório mede (a calculadora), o médico explica o exame (o narrador). O médico não muda o resultado do exame para a conversa ficar mais bonita.

## Três perfis na demo, sem login

A demonstração abre com um seletor de perfis. Cada um é um cliente fictício com histórico sintético desde agosto, e a Central, o menu, a faixa do topo, o radar e as perguntas à IA se adaptam a ele ([docs/demo.md](docs/demo.md)).

| Perfil | O que aparece | Plano na proposta de negócio |
| --- | --- | --- |
| **Orçamento apertado** (Camila) | Mês no vermelho, cerca de R$ 5 por dia de orçamento, gastos atípicos e alerta de saldo negativo antes do salário. | Grátis (B2C freemium) |
| **Começando a investir** | Sobra no mês, aplicação mensal no CDB, primeiras ações e foco em juros, inflação e bolsa. | Premium (assinatura) |
| **Investidor** | Aportes em fundos e Tesouro, proventos de FIIs, dividendos e previsões da carteira acompanhada. | Via banco ou corretora parceira (B2B2C) |

Toda a interface e as respostas da Valyra AI alternam entre **português e inglês** no seletor `PT | EN`, mantendo valores em `BRL`. O `npm test` reprova qualquer frase da interface sem tradução.

## Modelo de negócio (proposta)

Proposta de receita da equipe, já refletida nos perfis da demo:

- **B2C freemium:** o plano grátis cobre o orçamento do dia a dia; a assinatura Premium aprofunda o contexto econômico para quem começa a investir.
- **B2B2C:** bancos, cooperativas e corretoras oferecem a Valyra aos próprios clientes como camada de educação e contexto financeiro.
- **Princípio da proposta:** sem venda de dados e sem comissão por produto, para que a Valyra não tenha incentivo para empurrar investimento e possa explicar sem viés.

## Diferenciais técnicos verificáveis

- **Governança temporal sem vazamento de dados:** `observation_date`, `published_at` e `ingested_at` são colunas distintas em tabela *append-only* (`signals`). O seletor **"Ver como estava em"** (`as_of`) reconstrói radar e previsões só com o que já tinha sido publicado no corte, e o estudo *walk-forward* da soja aplica *purge gap* de 5 pregões.
- **Camada técnica em todas as telas:** gavetas com as fórmulas aplicadas (concentração HHI, juro real ex-post de Fisher, anomalia climática contra 10 anos, parâmetros de Holt amortecido e pesos Ridge do modelo `M1`).
- **Honestidade estatística:** o estudo da soja mede **amplitude de oscilação (risco)**, nunca direção de preço. Quando o modelo com clima (`M1`) não supera o baseline de mercado (`M0`) no erro *walk-forward*, a tela mostra isso.
- **IA resiliente e de custo controlado:** cadeia **Gemini → Groq → OpenRouter → OpenAI (`gpt-4o-mini`)**, com reservas gratuitas automáticas e limite de gasto no painel do provedor pago ([ADR-0002](docs/adr/0002-provedor-llm.md), [ADR-0014](docs/adr/0014-reserva-groq.md), [ADR-0015](docs/adr/0015-reserva-openrouter.md)).

## Fontes públicas e limites

- **Fontes ativas ([ADR-0012](docs/adr/0012-fontes-alpha.md), [ADR-0013](docs/adr/0013-relatorio-semanal-noticias.md)):** Banco Central (`SGS` 432 Selic, 12 CDI, 433 IPCA, 1 Dólar PTAX e 27575 IC-Br Agropecuária), `brapi.dev` (`PETR4`, `VALE3`, `ITUB4`, `MGLU3` e `SLCE3`), `Open-Meteo` (Sorriso-MT, Rio Verde-GO e Mogi das Cruzes-SP) e RSS públicos (Agência Brasil, BCB e IBGE).
- **Dados da demo:** apenas extratos sintéticos (`datasets/samples/`). Indicadores e manchetes não provam causa sobre gastos individuais.
- **Fora do escopo do MVP:** autenticação multiusuário real, Open Finance, histórico de chat persistido, cotações monetárias em reais no contrato da IA e armazenamento analítico em DuckDB/Parquet.

## Arquitetura e hospedagem

Monolito modular ([ADR-0001](docs/adr/0001-monolito-modular.md)) com contrato OpenAPI gerado e tipado de ponta a ponta.

| Parte | Tecnologia | Onde roda (plano gratuito) |
| --- | --- | --- |
| Landing + app | React, TypeScript e Vite, com tipos gerados do OpenAPI | [Vercel](https://valyra-landing.vercel.app/) |
| API | Python 3.12, FastAPI, SQLAlchemy e Alembic | [Render Free](https://valyra-api.onrender.com/health) (acorda em cerca de 1 minuto após inatividade) |
| Banco | PostgreSQL | Neon Free |
| Coleta Alpha | GitHub Actions agendado (séries e notícias) | [`alpha-ingest.yml`](.github/workflows/alpha-ingest.yml) |
| IA | Gemini, com reservas Groq, OpenRouter e OpenAI | APIs dos provedores |

Detalhes em [docs/architecture.md](docs/architecture.md), [docs/deploy.md](docs/deploy.md) e [docs/api-design.md](docs/api-design.md).

## Equipe UaiScript

| Integrante | Papel |
| --- | --- |
| **Samuel Carlos** | Back end |
| **Breno Souza** | Machine learning e IA |
| **Bernardo de Castro** | Front end |
| **Willian Douglas** | Banco de dados e suporte full stack |

## Execução local

Pré-requisitos (detalhes e Windows em [CONTRIBUTING.md](CONTRIBUTING.md)): Python 3.12+, `uv`, Docker Compose e Node.js 22.12+.

```bash
# Backend + banco local
make sync && make migrate && make seed && make dev

# Front (landing em / e app em #/app)
npm --prefix apps/web ci --ignore-scripts
npm --prefix apps/web run dev
```

Principais variáveis opcionais em `.env` (veja [`.env.example`](.env.example), [ai-client.md](docs/ai-client.md) e [deploy.md](docs/deploy.md)):

| Variável | Função |
| --- | --- |
| `DEMO_TODAY` | Fixa a data de negócio (`YYYY-MM-DD`) para manter resumos e projeções estáveis na demonstração. |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Provedor primário da Valyra AI. |
| `GROQ_API_KEY` / `OPENROUTER_API_KEY` | Reservas gratuitas automáticas em caso de indisponibilidade ou cota. |
| `OPENAI_API_KEY` | Fallback final (`gpt-4o-mini`), com limite de gasto no painel da OpenAI. |
| `BRAPI_TOKEN` | Habilita `SLCE3` na `brapi.dev` para o estudo da soja; sem token, os 4 tickers livres seguem ativos. |

Carga histórica das séries públicas (também via `workflow_dispatch` em [`alpha-ingest.yml`](.github/workflows/alpha-ingest.yml)):

```bash
uv run --locked --directory services/api python -m valyra.scripts.ingest_alpha --backfill-days 1095
uv run --locked --directory services/api python -m valyra.scripts.ingest_news
```

## Qualidade e documentação

```bash
make lint && make test                  # API: Ruff, import-linter, suítes unitária e PostgreSQL
npm --prefix apps/web run check         # Sincronismo OpenAPI -> TypeScript + tsc
npm --prefix apps/web test              # Regras financeiras, gráficos e cobertura PT/EN
python infra/check_docs.py              # Limites de contexto e links locais
```

Mapa completo em [docs/README.md](docs/README.md), glossário em [docs/glossary.md](docs/glossary.md) e decisões em [docs/adr/](docs/adr/).

---

## English summary

**Valyra** is a financial intelligence platform built by team **UaiScript** for **Hack Brasil 2026**. It connects a person's monthly budget (**micro**) with the economic context (**macro**) and explains the link between them with verifiable evidence.

- 🎬 **Pitch video (up to 3 min):** _link coming soon_
- **Live app (no login, `PT | EN` switch at the top):** <https://valyra-landing.vercel.app/#/app>
- **Landing page:** <https://valyra-landing.vercel.app/>

**The problem.** People on a tight budget see their bank statement on one side and the news on the other, with no idea what actually hits their wallet. Our persona, **Camila** (29, salaried, Belo Horizonte), runs out of salary before the month ends. She needs to know how much she can still spend per day, when her balance will get tight, and which economic signals may weigh on what she pays and what she saves.

**What Valyra does.**

- **Budget planning:** CSV import, recurring and unusual expense detection, per-category budget with a **remaining daily limit**, candlestick cash-flow projection (day/week/month) and cash-pressure alerts.
- **Alternative Alpha:** an economic radar (Central Bank of Brazil, B3 stocks, weather), **profile-based forecasts** with 1,000 simulated scenarios, 80%/95% bands and backtesting, a **soybean chain study** (rainfall in Mato Grosso × `SLCE3`), and a **weekly news report** linking each public headline to the budget categories it may affect.
- **Valyra AI:** a chat that explains numbers already computed by the server, citing only real evidence IDs with source, date and stated limitations. No buy or sell recommendations.

**The calculator and the narrator.** No number is produced by a language model. Deterministic, auditable code computes everything in integer cents; the AI only narrates and must cite evidence that passes numeric and structural validation. Time-aware data (`observation_date`, `published_at`, `ingested_at`) and an "as of" selector prevent data leakage.

**Demo profiles.** *Tight budget* (free tier), *Starting to invest* (Premium) and *Investor* (offered through partner banks and brokers, B2B2C), each with synthetic history since August.

**Business model (proposal).** B2C freemium plus B2B2C distribution through banks, credit unions and brokers. The proposal rules out selling data and taking product commissions, so Valyra can explain without bias.

**Stack and hosting.** React + TypeScript + Vite on Vercel; Python 3.12 + FastAPI on Render Free; PostgreSQL on Neon Free; scheduled data collection on GitHub Actions; Gemini with Groq, OpenRouter and OpenAI as fallbacks. All on free tiers.

**Team UaiScript.** Samuel Carlos (back end), Breno Souza (machine learning and AI), Bernardo de Castro (front end), Willian Douglas (database and full-stack support).
