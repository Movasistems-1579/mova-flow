# MOVA Flow | Contrato inicial de API

**Status:** desenho de interface; endpoints não existem ainda.

## Convenções

- API versionada sob `/api/v1`.
- JSON UTF-8; timestamps ISO 8601 UTC.
- Sessão validada no servidor em toda rota privada.
- Erros com `code`, `message` e `request_id`; nunca incluir stack trace ou segredo.
- Paginação por cursor para históricos extensos.

## Rotas propostas

| Método | Rota | Finalidade |
|---|---|---|
| `GET` | `/workspaces` | listar workspaces do usuário |
| `POST` | `/workspaces` | criar workspace |
| `GET` | `/workspaces/{id}/workflows` | listar fluxos |
| `POST` | `/workspaces/{id}/workflows` | criar rascunho |
| `GET` | `/workflows/{id}` | obter fluxo e estado |
| `PATCH` | `/workflows/{id}` | atualizar rascunho |
| `POST` | `/workflows/{id}/validate` | validar definição |
| `POST` | `/workflows/{id}/publish` | publicar nova versão imutável |
| `POST` | `/workflows/{id}/execute` | solicitar execução manual |
| `GET` | `/executions/{id}` | consultar execução |
| `POST` | `/executions/{id}/cancel` | solicitar cancelamento |
| `POST` | `/executions/{id}/retry` | criar nova tentativa |

## Exemplo: solicitar execução

Request:

```http
POST /api/v1/workflows/wf_123/execute
Idempotency-Key: 4b7a... (gerada pelo cliente)
Content-Type: application/json
```

```json
{ "input": { "source": "manual" } }
```

Response `202 Accepted`:

```json
{
  "execution": {
    "id": "ex_123",
    "workflow_id": "wf_123",
    "version": 1,
    "status": "queued",
    "created_at": "2026-12-15T12:00:00Z"
  }
}
```

## Códigos de erro sugeridos

- `AUTH_REQUIRED`: sessão ausente ou inválida.
- `WORKSPACE_FORBIDDEN`: usuário sem permissão.
- `WORKFLOW_NOT_FOUND`: fluxo inexistente ou não visível ao usuário.
- `WORKFLOW_NOT_PUBLISHED`: não há versão publicada executável.
- `WORKFLOW_INVALID`: definição não passou na validação.
- `IDEMPOTENCY_CONFLICT`: mesma chave usada com payload incompatível.
- `EXECUTION_LIMIT_REACHED`: limite de execução/concorrência atingido.
- `INTEGRATION_NOT_READY`: integração não configurada ou revogada.

## Observação

A API deve ser implementada em backend confiável. Não conectar o browser diretamente ao banco com credenciais privilegiadas. O contrato de autenticação e o formato final de IDs dependem da validação do Neon Auth.
