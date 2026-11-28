"""Orquestração e adaptador Finance com contexto, cliente e leitura substituídos."""

from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import UUID, uuid4

import pytest
from sqlalchemy.orm import Session

from tests.ai.factories import (
    ACCOUNT_ID,
    AS_OF,
    BUILT_AT,
    context_data,
    crowded_context,
    money_evidence,
)
from valyra.ai import service
from valyra.ai.domain import EvidenceContextError, EvidenceReferenceError, UnsupportedClaimError
from valyra.ai.schemas import (
    EvidenceContext,
    EvidenceItem,
    ExplainRequest,
    HistoryMessage,
    LLMPayload,
    LLMResponse,
)
from valyra.alpha.forecast_service import ProfileForecasts
from valyra.alpha.news_service import WeeklyReport
from valyra.alpha.service import Radar

EMPTY_RADAR = Radar(
    as_of=datetime(2026, 1, 1, tzinfo=UTC), indicators=[], signals=[], last_ingested_at=None
)
EMPTY_NEWS = WeeklyReport(
    as_of=datetime(2026, 1, 1, tzinfo=UTC),
    week_start=datetime(2025, 12, 25, tzinfo=UTC),
    themes=[],
    total=0,
    unmatched=0,
    sources=[],
    last_ingested_at=None,
)

NO_FORECASTS = ProfileForecasts(
    profile=None,
    as_of=datetime(2026, 1, 1, tzinfo=UTC),
    computed_at=datetime(2026, 1, 1, tzinfo=UTC),
    items=[],
)

CUT = datetime.fromisoformat(AS_OF.replace("Z", "+00:00"))
BUILT = datetime.fromisoformat(BUILT_AT.replace("Z", "+00:00"))
USER_ID = UUID("00000000-0000-0000-0000-000000000001")


def request():
    return ExplainRequest(question="Explique meu contexto", account_id=ACCOUNT_ID)


def context(**changes):
    return EvidenceContext.model_validate(context_data(evidences=[money_evidence()]) | changes)


def reply(answer="Saldo de referência R$ 5.000,00.", ids=("e1",)):
    return LLMPayload(answer=answer, evidence_ids=list(ids), uncertainty="alta", limitations=[])


@pytest.mark.parametrize("language", ["pt", "en"])
@pytest.mark.parametrize("failure", ["number", "citation", "schema"])
def test_reserva_rejeitada_vira_amostra_original_sem_texto_do_modelo(language, failure, caplog):
    original = context()
    before = original.model_dump_json()

    def invalid(sent):
        # Nem a recuperação pode confiar no contexto mutável recebido pelo cliente.
        sent.context_data.evidences.clear()
        if failure == "schema":
            raise service.llm_client.LLMParseError("SEGREDO", provider="openrouter")
        return LLMResponse(
            provider="openrouter",
            model="modelo-interno",
            **reply(
                "SEGREDO R$ 999,00.", ("inventado" if failure == "citation" else "e1",)
            ).model_dump(),
        )

    response = service.explain_with_context(
        request().model_copy(update={"language": language}), original, client=invalid
    )
    assert response.uncertainty == "alta"
    assert response.evidences == original.evidences
    assert response.evidences[0].value.amount_cents == 500000
    assert response.answer == service._RESERVE_SUMMARY[language]
    assert service._RESERVE_NOTICE[language] in response.limitations
    assert "SEGREDO" not in response.model_dump_json() + caplog.text
    assert "999" not in response.model_dump_json()
    assert "modelo-interno" not in response.model_dump_json()
    assert original.model_dump_json() == before


def test_reserva_valida_preserva_resposta_e_declara_modo():
    result = LLMResponse(provider="openrouter", model="interno", **reply().model_dump())
    response = service.explain_with_context(request(), context(), client=lambda _: result)
    assert response.answer == result.answer
    assert response.evidences == context().evidences
    assert service._RESERVE_NOTICE["pt"] in response.limitations


@pytest.mark.parametrize("provider", ["gemini", "groq", "openai"])
def test_recuperacao_nao_esconde_rejeicao_de_outros_provedores(provider):
    result = LLMResponse(provider=provider, model="interno", **reply("R$ 999,00.").model_dump())
    with pytest.raises(UnsupportedClaimError):
        service.explain_with_context(request(), context(), client=lambda _: result)


def transaction(**changes):
    return SimpleNamespace(
        **(
            {
                "id": uuid4(),
                "account_id": UUID(ACCOUNT_ID),
                "amount_cents": -8990,
                "date": date(2026, 11, 3),
                "updated_at": datetime(2026, 11, 3, tzinfo=UTC),
                "import_batch_id": uuid4(),
                "description": "DADO-RESERVADO",
            }
            | changes
        )
    )


@pytest.fixture
def finance(monkeypatch):
    account = SimpleNamespace(
        id=UUID(ACCOUNT_ID),
        balance_cents=500000,
        balance_as_of=date(2026, 11, 1),
        updated_at=datetime(2026, 11, 1, tzinfo=UTC),
    )
    get = Mock(return_value=account)
    transactions = Mock(return_value=([], 0))
    monkeypatch.setattr(service.finance_service, "get_account_for_user", get)
    monkeypatch.setattr(service.finance_service, "list_transactions", transactions)
    # Sem lote concluído, a montagem não calcula resumo, orçamento nem projeção.
    batches = Mock(return_value=[])
    monkeypatch.setattr(service.finance_service, "list_completed_import_batches", batches)
    monkeypatch.setattr(service.finance_service, "is_anomalous", Mock(return_value=False))
    # Radar vazio: sem coletas Alpha, o contexto declara a ausência como limitação.
    monkeypatch.setattr(service.alpha_service, "get_radar", Mock(return_value=EMPTY_RADAR))
    # Sem notícias coletadas: o relatório semanal não acrescenta evidências.
    monkeypatch.setattr(service.news_service, "get_weekly_report", Mock(return_value=EMPTY_NEWS))
    # Sem previsões (ADR-0016): estes testes não dependem da coleta Alpha.
    monkeypatch.setattr(service.forecast_service, "get_forecasts", Mock(return_value=NO_FORECASTS))
    return SimpleNamespace(
        account=account,
        get=get,
        transactions=transactions,
        batches=batches,
        session=Mock(spec=Session),
    )


def clock():
    return Mock(side_effect=[CUT, BUILT])


def test_cliente_nao_pode_adulterar_contexto_e_validar_seu_numero_inventado():
    original = context()
    before = original.model_dump_json()

    def malicious(sent):
        sent.context_data.evidences[0] = EvidenceItem.model_validate(
            money_evidence(value={"kind": "money", "amount_cents": 99900})
        )
        return reply("Saldo de referência R$ 999,00.")

    with pytest.raises(UnsupportedClaimError):
        service.explain_with_context(request(), original, client=malicious)
    assert original.model_dump_json() == before


def test_evidencia_omitida_pelo_tamanho_nao_pode_ser_citada_pelo_modelo():
    original = EvidenceContext.model_validate(crowded_context())
    omitted_id = original.evidences[-1].evidence_id

    def client(sent):
        assert omitted_id not in {item.evidence_id for item in sent.context_data.evidences}
        return reply("Informação sem suporte.", (omitted_id,))

    with pytest.raises(EvidenceReferenceError):
        service.explain_with_context(request(), original, client=client)


def test_historico_antigo_e_omitido_antes_das_evidencias_sem_cortar_mensagens():
    history = [HistoryMessage(role="user", content="á" * 4000) for _ in range(10)]

    def client(sent):
        assert 0 < len(sent.history) < len(history)
        assert all(message.content == "á" * 4000 for message in sent.history)
        assert sent.context_data.evidences == context().evidences
        return reply()

    response = service.explain_with_context(request(), context(), history=history, client=client)
    assert any("histórico de conversa" in text for text in response.limitations)
    assert len(history) == 10


def test_finance_autoriza_antes_de_produtor_substituivel_e_cliente(finance):
    order = []
    finance.get.side_effect = lambda *args: (order.append("authorize"), finance.account)[1]

    def provider(as_of):
        order.append("context")
        assert as_of == CUT
        return context()

    def client(sent):
        order.append("client")
        return reply()

    result = service.explain_for_account(
        finance.session, USER_ID, request(), client=client, context_provider=provider, clock=clock()
    )
    assert order == ["authorize", "context", "client"]
    assert result.evidences[0].value.amount_cents == 500000
    finance.get.assert_called_once_with(finance.session, USER_ID, UUID(ACCOUNT_ID))
    finance.transactions.assert_not_called()
    finance.session.commit.assert_not_called()
    finance.session.rollback.assert_not_called()


@pytest.mark.parametrize(
    "change",
    [
        {"as_of": "2026-11-16T12:00:00Z"},
        {"built_at": "2026-11-18T12:00:00Z"},
        {"account_id": "00000000-0000-0000-0000-000000000999", "evidences": []},
    ],
)
def test_produtor_nao_pode_escolher_corte_ou_conta_diferente(finance, change):
    client = Mock()
    with pytest.raises(EvidenceContextError):
        service.explain_for_account(
            finance.session,
            USER_ID,
            request(),
            client=client,
            context_provider=lambda _: context(**change),
            clock=clock(),
        )
    client.assert_not_called()


def test_movimentacoes_usam_servico_publico_e_nao_enviam_descricao_ao_llm(finance):
    tx = transaction()
    finance.transactions.return_value = ([(tx, object())], 1)

    def client(sent):
        assert "DADO-RESERVADO" not in sent.model_dump_json()
        item = sent.context_data.evidences[1]
        assert item.source.record_id == tx.id
        assert item.source.import_batch_id == tx.import_batch_id
        assert item.value.amount_cents == -8990
        assert item.basis == "observed" and item.period.start == tx.date
        return reply("Movimentação importada: R$ -89,90.", (item.evidence_id,))

    response = service.explain_for_account(
        finance.session, USER_ID, request(), client=client, clock=clock()
    )
    assert response.evidences[0].value.amount_cents == tx.amount_cents


@pytest.mark.parametrize(
    "field,value",
    [("balance_cents", 2**63 - 1), ("balance_as_of", date(2026, 11, 18)), ("updated_at", BUILT)],
)
def test_saldo_incompativel_ou_futuro_e_omitido_com_limitacao(finance, field, value):
    setattr(finance.account, field, value)
    client = Mock()
    result = service.explain_for_account(
        finance.session, USER_ID, request(), client=client, clock=clock()
    )
    assert result.evidences == [] and result.uncertainty == "alta"
    assert result.limitations
    client.assert_not_called()


def test_insuficiencia_deterministica_segue_o_idioma_pedido(finance):
    finance.account.balance_cents = 2**63 - 1
    client = Mock()
    body = request().model_dump() | {"language": "en"}
    result = service.explain_for_account(
        finance.session, USER_ID, ExplainRequest(**body), client=client, clock=clock()
    )
    assert result.answer.startswith("There is not enough evidence")
    assert "No eligible evidence was available for this explanation." in result.limitations
    client.assert_not_called()


def test_saldo_zero_informado_e_diferente_de_ausencia_de_dados(finance):
    finance.account.balance_cents = 0
    client = Mock(return_value=reply("Referência de R$ 0,00.", ("account_reference_balance",)))
    result = service.explain_for_account(
        finance.session, USER_ID, request(), client=client, clock=clock()
    )
    assert result.evidences[0].value.amount_cents == 0
    client.assert_called_once()


def test_transacoes_inelegiveis_sao_omitidas_sem_zero_sintetico(finance):
    rows = [
        transaction(date=date(2026, 11, 18)),
        transaction(updated_at=BUILT),
        transaction(amount_cents=2**63 - 1),
    ]
    finance.transactions.return_value = ([(row, object()) for row in rows], 3)
    client = Mock(return_value=reply("Referência R$ 5.000,00.", ("account_reference_balance",)))
    result = service.explain_for_account(
        finance.session, USER_ID, request(), client=client, clock=clock()
    )
    assert len(client.call_args.args[0].context_data.evidences) == 1
    assert any("posteriores" in text for text in result.limitations)
    assert any("precisão" in text for text in result.limitations)
    assert len(result.evidences) == 1


def test_transacao_de_outra_conta_nao_pode_compor_contexto(finance):
    finance.transactions.return_value = ([(transaction(account_id=uuid4()), object())], 1)
    client = Mock()
    with pytest.raises(EvidenceContextError):
        service.explain_for_account(
            finance.session, USER_ID, request(), client=client, clock=clock()
        )
    client.assert_not_called()


@pytest.mark.parametrize("times", [[CUT.replace(tzinfo=None)], [CUT, CUT - timedelta(seconds=1)]])
def test_relogio_invalido_falha_sem_chamar_cliente(finance, times):
    client = Mock()
    with pytest.raises(EvidenceContextError):
        service.explain_for_account(
            finance.session, USER_ID, request(), client=client, clock=Mock(side_effect=times)
        )
    client.assert_not_called()


def test_contexto_cheio_preserva_soja_previsoes_e_manchetes_dentro_de_100_itens(
    finance, monkeypatch
):
    from decimal import Decimal

    from valyra.alpha.domain import ALL_SERIES, SoyVolatility
    from valyra.alpha.forecast import SPECS, Band, FanPoint, Forecast, Observation, View
    from valyra.alpha.forecast_service import InputSeries
    from valyra.alpha.news import THEMES
    from valyra.alpha.news_service import NewsView, ThemeView
    from valyra.alpha.service import IndicatorView, Point

    txs = [(transaction(date=date(2026, 11, 3)), object()) for _ in range(20)]
    finance.transactions.return_value = (txs, 25)
    batch_id = uuid4()
    calc_items = [
        EvidenceItem.model_validate(
            {
                "evidence_id": f"calc_fin_{i}",
                "metric_key": "finance.month.category_total",
                "label": f"Total categoria {i}",
                "basis": "observed",
                "source": {
                    "kind": "calculation",
                    "module": "finance",
                    "method_key": "finance.month_summary",
                    "method_version": "adr-0010",
                    "computed_at": CUT.isoformat(),
                    "input_scope": {
                        "account_id": ACCOUNT_ID,
                        "period": {"start": "2026-11-01", "end": "2026-11-17"},
                        "import_batch_ids": [str(batch_id)],
                    },
                },
                "value": {"kind": "money", "amount_cents": -1000 * (i + 1)},
                "period": {"start": "2026-11-01", "end": "2026-11-17"},
            }
        )
        for i in range(49)
    ]
    monkeypatch.setattr(service, "_calculation_evidences", lambda *_: calc_items)

    src = SimpleNamespace(id=uuid4(), name="Fonte Pública", slug="bcb-sgs", license="Aberta")
    indicators = []
    last_ids = {}
    for idx, series in enumerate(ALL_SERIES):
        p1_id, p2_id = uuid4(), uuid4()
        last_ids[series.key] = p2_id
        indicators.append(
            IndicatorView(
                series=series,
                source=src,
                history=[
                    Point(
                        signal_id=p1_id,
                        signal_key=f"{series.key}:2026-11-10",
                        revision_id=1,
                        observation_date=date(2026, 11, 10),
                        value=Decimal("1.10"),
                        published_at=CUT - timedelta(days=2),
                        published_at_estimated=True,
                        ingested_at=CUT - timedelta(days=2),
                        source_url=f"https://example.org/alpha/{idx}/1",
                    ),
                    Point(
                        signal_id=p2_id,
                        signal_key=f"{series.key}:2026-11-15",
                        revision_id=1,
                        observation_date=date(2026, 11, 15),
                        value=Decimal("1.25"),
                        published_at=CUT - timedelta(days=1),
                        published_at_estimated=False,
                        ingested_at=CUT - timedelta(days=1),
                        source_url=f"https://example.org/alpha/{idx}/2",
                    ),
                ],
            )
        )
    soy = SoyVolatility(
        status="ready",
        first_observation_date=date(2026, 8, 1),
        last_observation_date=date(2026, 11, 16),
        m0_forecast_pct="2.1000",
        m1_forecast_pct="2.5000",
        mae_m0_pp="0.7000",
        mae_m1_pp="0.5500",
    )
    radar = Radar(
        as_of=CUT,
        indicators=indicators,
        signals=[],
        last_ingested_at=CUT - timedelta(hours=1),
        soy_volatility=soy,
        model_record_ids=[last_ids["brapi:SLCE3:change_pct"]],
    )
    monkeypatch.setattr(service.alpha_service, "get_radar", lambda *_: radar)

    spec_kinds = ("acoes_1m", "dolar_1m", "selic_6m", "agro_6m")
    f_items = []
    for kind in spec_kinds:
        spec = SPECS[kind]
        in_series = [
            InputSeries(
                key=k,
                title=k,
                origin="coleta",
                source_slug="bcb-sgs",
                source_name="SGS",
                source_url="https://example.org/sgs",
                license="Aberta",
                observations=60,
                first_day=date(2025, 1, 1),
                last_day=date(2026, 11, 15),
                last_published_at=CUT - timedelta(days=1),
                last_ingested_at=CUT - timedelta(days=1),
                published_at_estimated=False,
                last_signal_id=last_ids.get(k, uuid4()),
                last_signal_key=f"{k}:2026-11-15",
                last_revision_id=1,
                source_id=src.id,
            )
            for k in spec.inputs
        ]
        fc = Forecast(
            spec=spec,
            current=10.0,
            current_label="hoje",
            headline=Band(1.0, 2.0, 3.0, 4.0, 5.0),
            chance=0.55,
            history=[Observation(date(2026, 11, 15), 10.0)],
            fan=[FanPoint(date(2026, 12, 15), Band(1.0, 2.0, 3.0, 4.0, 5.0))],
            chart_unit="%",
            backtest=None,
            view=View(stance="neutra", headline="Cenário estável", text="Texto da visão."),
            observations=60,
            first_day=date(2025, 1, 1),
            last_day=date(2026, 11, 15),
        )
        f_items.append((fc, in_series))
    monkeypatch.setattr(
        service.forecast_service,
        "get_forecasts",
        lambda *_, **__: ProfileForecasts("investidor", CUT, CUT, f_items),
    )

    news_views = [
        ThemeView(
            theme=THEMES[i % len(THEMES)],
            items=[
                NewsView(
                    signal_id=uuid4(),
                    signal_key=f"news:ab:{i}",
                    revision_id=1,
                    title=f"Manchete pública {i}",
                    summary="",
                    url=f"https://example.org/news/{i}",
                    source=src,
                    observation_date=date(2026, 11, 15),
                    published_at=CUT - timedelta(hours=3),
                    ingested_at=CUT - timedelta(hours=2),
                    tickers=(),
                )
            ],
        )
        for i in range(8)
    ]
    monkeypatch.setattr(
        service.news_service,
        "get_weekly_report",
        lambda *_: WeeklyReport(CUT, CUT - timedelta(days=7), news_views, 8, 0, [src], CUT),
    )

    captured = {}

    def client(sent):
        captured["ctx"] = sent.context_data
        captured["request"] = sent
        return reply("Saldo de referência R$ 5.000,00.", ("account_reference_balance",))

    res = service.explain_for_account(
        finance.session, USER_ID, request(), client=client, clock=clock()
    )
    ctx = captured["ctx"]
    ids = {e.evidence_id for e in ctx.evidences}
    # Cem é teto de quantidade; metadados também precisam caber no teto de bytes.
    # O corte por tamanho pode reduzir mais itens sem perder as evidências essenciais.
    assert 0 < len(ctx.evidences) <= 100
    assert len(service.llm_client._build_user_prompt(captured["request"]).encode("utf-8")) <= 64000
    assert {"soy_m1_5d", "soy_m0_5d", "soy_mae_m1", "soy_mae_m0"} <= ids
    assert len([i for i in ids if i.startswith("forecast_")]) == 20
    assert len([i for i in ids if i.startswith("news_")]) == 8
    assert all(f"alpha_{sid.hex}" in ids for sid in last_ids.values())
    assert any("Histórico parcial" in lim for lim in res.limitations)
    assert any("Parte dos indicadores Alpha" in lim for lim in res.limitations)
