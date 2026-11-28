# Valyra

**Inteligência financeira para planejar o orçamento e compreender o contexto dos investimentos.**

- **Apresentação publicada:** <https://valyra-landing.vercel.app/>
- **Aplicação interativa (`PT` / `EN`):** <https://valyra-landing.vercel.app/#/app>
- **API pública (`/health` e OpenAPI):** <https://valyra-api.onrender.com/health>

O Valyra é uma plataforma de inteligência financeira pessoal desenvolvida pela equipe **UaiScript** para o **Hack Brasil 2026**. A plataforma ajuda pessoas físicas a antecipar pressões no orçamento mensal e a compreender riscos econômicos relevantes para o bolso e para os ativos que acompanham — com procedência auditável, controle estrito contra vazamento temporal (*zero data leakage*) e separação clara entre cálculo determinístico e explicação por IA.

## A calculadora e o narrador

No Valyra, **nenhum número é calculado ou inventado por um modelo de linguagem**:

1. **A calculadora (código determinístico e auditável):** o backend calcula saldos, recorrências, anomalias, limite diário e projeção de caixa em **centavos inteiros** ([ADR-0009](docs/adr/0009-dinheiro-em-centavos.md), [ADR-0010](docs/adr/0010-calculos-finance.md)), simula **1.000 cenários com semente fixa** para previsões econômicas por perfil ([ADR-0016](docs/adr/0016-previsoes-por-perfil.md)) e ajusta por regressão **Ridge em forma fechada** um estudo multivariado de oscilação na cadeia da soja cruzando **clima em Mato Grosso × `SLCE3` na B3** ([ADR-0017](docs/adr/0017-modelo-oscilacao-soja.md)).
2. **O narrador (`Valyra AI`):** recebe contexto tipado montado exclusivamente no servidor, cita apenas IDs de evidências existentes e passa por validação lexical e estrutural de números, datas ISO, moedas e unidades antes de entregar qualquer resposta ([ADR-0011](docs/adr/0011-contrato-evidencias-ia.md), [ai-validation.md](docs/ai-validation.md)).

## Os três módulos integrados

| Módulo | O que entrega na prática |
| --- | --- |
| **Valyra Finance** | Importação CSV idempotente com rejeições detalhadas, categorização, detecção de recorrências e gastos atípicos, orçamento por categoria com **limite diário restante**, projeção de caixa em velas (dia/semana/mês) e alertas automáticos de pressão de caixa. |
| **Alternative Alpha** | Radar econômico (`BCB/SGS`, `brapi.dev`, `Open-Meteo`), relatório semanal de notícias (`Agência Brasil`, `BCB`, `IBGE`), **Previsões por Perfil** (`Holt amortecido` e `passeio aleatório`, faixas de 80%/95%, chance simulada e teste com o passado) e **Estudo Multivariado da Cadeia da Soja (`M0` mercado vs. `M1` mercado + anomalia hídrica em Sorriso-MT)** com validação *walk-forward* e *purge gap*. |
| **Valyra AI** | Chat lateral (`Ctrl+K`) e tela dedicada que conectam o contexto pessoal (**Micro**) e o econômico (**Macro**) sem inferir causalidade espúria nem fazer recomendação de compra ou venda, com cadeia resiliente de provedores (**Gemini → Groq → OpenRouter → OpenAI**). |

## Diferenciais técnicos verificáveis

- **Governança temporal anti-leakage:** `observation_date` (referência medida), `published_at` (divulgação) e `ingested_at` (coleta) são colunas distintas em tabela *append-only* (`signals`). O seletor **"Ver como estava em"** (`as_of`) reconstrói radar e previsões apenas com revisões já publicadas até o corte, e o estudo *walk-forward* da soja aplica *purge gap* de 5 pregões.
- **Perfis sintéticos prontos para demonstração:** seletor imediato entre **Orçamento apertado**, **Começando a investir** e **Investidor** (`X-Valyra-Profile`), semeados automaticamente com quatro meses de histórico sintético, além da conta neutra para importação de CSV ao vivo ([demo.md](docs/demo.md)).
- **Camada técnica inspecionável:** todas as telas oferecem gavetas com as fórmulas aplicadas (índice HHI de concentração, juro real ex-post de Fisher, anomalia climática contra 10 anos, parâmetros $\alpha, \beta, \phi, \sigma$ de Holt e pesos Ridge do `M1`).
- **Experiência 100% bilíngue (`PT` / `EN`):** alternador instantâneo em toda a interface e nas respostas da `Valyra AI`, mantendo valores em `BRL` com formatação e validação estrita de literais no idioma selecionado (garantido em `npm test`).

## Fontes públicas, limites e escopo do MVP

- **Fontes ativas ([ADR-0012](docs/adr/0012-fontes-alpha.md), [ADR-0013](docs/adr/0013-relatorio-semanal-noticias.md), [ADR-0016](docs/adr/0016-previsoes-por-perfil.md), [ADR-0017](docs/adr/0017-modelo-oscilacao-soja.md)):** Banco Central (`SGS` 432 Selic, 12 CDI, 433 IPCA, 1 Dólar PTAX e 27575 IC-Br Agropecuária), `brapi.dev` (`PETR4`, `VALE3`, `ITUB4`, `MGLU3` e `SLCE3` com `BRAPI_TOKEN`), `Open-Meteo` (Sorriso-MT, Rio Verde-GO e Mogi das Cruzes-SP) e feeds RSS públicos (`Agência Brasil`, `BCB`, `IBGE`).
- **Limites explícitos:** a demonstração utiliza exclusivamente extratos sintéticos (`datasets/samples/`). Indicadores e manchetes não provam causa sobre gastos individuais; o estudo da soja estima **amplitude de oscilação realizada (risco)** em janela curta experimental — nunca direção de preço nem recomendação de investimento. Quando o modelo com clima (`M1`) não supera o baseline de mercado (`M0`) no erro *walk-forward*, esse resultado empírico é exibido de forma transparente.
- **Fora do escopo atual:** autenticação multiusuário real, Open Finance/conexão bancária, persistência de histórico de chat, cotações monetárias em reais no contrato da IA e armazenamento analítico em DuckDB/Parquet.

## Execução rápida e configuração

Pré-requisitos (detalhes e Windows em [CONTRIBUTING.md](CONTRIBUTING.md)): Python 3.12+, `uv`, Docker Compose e Node.js 22.12+.

```bash
# Backend + banco local
make sync && make migrate && make seed && make dev

# Frontend (landing em / e app em #/app)
npm --prefix apps/web ci --ignore-scripts
npm --prefix apps/web run dev
```

Principais variáveis opcionais em `.env` (veja [`.env.example`](.env.example), [ai-client.md](docs/ai-client.md) e [deploy.md](docs/deploy.md)):

| Variável | Função |
| --- | --- |
| `DEMO_TODAY` | Fixa a data de negócio do Finance (`YYYY-MM-DD`, ex.: `2026-11-28`) para manter resumos e projeções estáveis na demonstração. |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Provedor primário da `Valyra AI` (padrão `gemini-3.8-flash`). |
| `GROQ_API_KEY` / `OPENROUTER_API_KEY` | Reservas gratuitas automáticas em caso de indisponibilidade ou limite de cota ([ADR-0014](docs/adr/0014-reserva-groq.md), [ADR-0015](docs/adr/0015-reserva-openrouter.md)). |
| `OPENAI_API_KEY` | Fallback final (`gpt-4o-mini`), protegido por *hard spend limit* no painel da OpenAI ([ADR-0002](docs/adr/0002-provedor-llm.md)). |
| `BRAPI_TOKEN` | Habilita a coleta de `SLCE3` na `brapi.dev` para o estudo da cadeia da soja; sem token, os 4 tickers livres continuam ativos e o estudo indica `insufficient_data`. |

Carga histórica das séries públicas (3 anos do SGS + 3 meses da `brapi` + 90 dias do `Open-Meteo`, também disponível via `workflow_dispatch` em [`.github/workflows/alpha-ingest.yml`](.github/workflows/alpha-ingest.yml)):

```bash
uv run --locked --directory services/api python -m valyra.scripts.ingest_alpha --backfill-days 1095
uv run --locked --directory services/api python -m valyra.scripts.ingest_news
```

## Qualidade e documentação

```bash
make lint && make test                  # API: Ruff, import-linter, suítes unitária e PostgreSQL
npm --prefix apps/web run check         # Sincronismo OpenAPI -> TypeScript + tsc
npm --prefix apps/web test              # Regras financeiras, gráficos e cobertura 100% PT/EN
python infra/check_docs.py              # Limites de contexto e integridade de links locais
```

Mapa completo em [docs/README.md](docs/README.md), estado efetivo em [docs/architecture.md](docs/architecture.md), contratos em [docs/api-design.md](docs/api-design.md) e roteiros de apresentação em [docs/demo.md](docs/demo.md).
