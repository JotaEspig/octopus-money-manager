# `src/backup/` — backup no Google Drive (fase 6 do plano)

Plano em [`docs/plano-migracao-banco.md`](../../docs/plano-migracao-banco.md). Este arquivo só mapeia.

| Arquivo | O que é |
|---|---|
| `backup.ts` | Formato (`octopus-backup` v1): todas as linhas do usuário + mercado usado; montar, compactar, validar, restaurar |
| `retention.ts` | O que manter: 7 diários, 8 semanais, 12 mensais |
| `drive.ts` | O pouco do Drive que se usa (pasta, enviar, listar, baixar, apagar), atrás de `DriveApi` |
| `service.ts` | Conectar (token cifrado no banco), backup agora / ao entrar / semanal, restaurar |
| `timers.ts` | Ligado por `src/instrumentation.ts`: backup ao subir o servidor e conferência semanal |

## Regras

- Escopo `drive.file`, pedido à parte do login (autorização incremental): o app
  só vê os arquivos que ele mesmo criou.
- O refresh token do Drive fica CIFRADO (`MONEY_SESSION_SECRET`) em
  `drive_backup.refresh_token_enc` — é o que permite o backup semanal sem
  ninguém no app. Desconectar apaga a linha (os arquivos ficam no Drive).
- Tabela nova de usuário entra em `USER_TABLES` (`backup.ts`), na ordem de
  inserção; cache recalculável NÃO entra.
- Restaurar substitui tudo do usuário numa transação e guarda antes uma cópia
  do banco em `data/restauracoes/`.
