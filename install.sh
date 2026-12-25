#!/usr/bin/env bash
#
# install.sh — instala o consultor de investimentos globalmente no Claude Code:
# o agente `consultor-investimentos`, três skills (estratégia, análise de mercado e
# `carteira-mcp`) e o servidor MCP `carteira`, que dá ao agente acesso somente-leitura
# aos números reais da carteira (`mcp/investments.ts`).
#
# O MCP usa o mesmo login dos scripts: `npm run auth:login -- --investimentos <ID>`
# grava o refresh token e a planilha em secrets/oauth-token.json. O servidor faz
# `chdir` para este repositório, então funciona de QUALQUER diretório.
#
# O MCP de finanças (`money-manager`) é registrado à parte — ver docs/mcp.md.
#
# Uso:
#   ./install.sh              # instala/atualiza
#   ./install.sh --uninstall  # remove agente, skills e servidor MCP
#
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CLAUDE_DIR="${HOME}/.claude"
AGENTS_DIR="${CLAUDE_DIR}/agents"
SKILLS_DIR="${CLAUDE_DIR}/skills"
# Config da época da service account (octopus-investments-manager); não é mais lida.
LEGACY_CONFIG_DIR="${XDG_CONFIG_HOME:-${HOME}/.config}/carteira"

SKILLS=(estrategia-investimentos analise-mercado carteira-mcp)
AGENTS=(consultor-investimentos)
MCP_NAME=carteira

TSX="${REPO_DIR}/node_modules/.bin/tsx"
MCP_ENTRY="${REPO_DIR}/mcp/investments.ts"
MCP_TSCONFIG="${REPO_DIR}/tsconfig.json"  # o alias @/ só resolve com o tsconfig do repo, qualquer que seja o cwd do cliente
TOKEN_FILE="${REPO_DIR}/secrets/oauth-token.json"

# ---- uninstall -------------------------------------------------------------
if [[ "${1:-}" == "--uninstall" ]]; then
  for a in "${AGENTS[@]}"; do
    rm -f "${AGENTS_DIR}/${a}.md" && echo "✓ Removido: ${AGENTS_DIR}/${a}.md"
  done
  for s in "${SKILLS[@]}"; do
    rm -rf "${SKILLS_DIR}/${s}" && echo "✓ Removido: ${SKILLS_DIR}/${s}"
  done
  if command -v claude >/dev/null 2>&1; then
    claude mcp remove "${MCP_NAME}" -s user >/dev/null 2>&1 && echo "✓ Servidor MCP removido: ${MCP_NAME}" || true
  fi
  echo
  echo "Desinstalado. As PLANILHAS NÃO FORAM TOCADAS — seus dados continuam lá."
  echo "Reinicie o Claude Code para atualizar a lista de skills e agentes."
  exit 0
fi

# ---- pré-checagens ---------------------------------------------------------
for a in "${AGENTS[@]}"; do
  [[ -f "${REPO_DIR}/.claude/agents/${a}.md" ]] \
    || { echo "ERRO: agente não encontrado: ${a}.md" >&2; exit 1; }
done
for s in "${SKILLS[@]}"; do
  [[ -f "${REPO_DIR}/.claude/skills/${s}/SKILL.md" ]] \
    || { echo "ERRO: skill inválida — SKILL.md não encontrado em ${s}" >&2; exit 1; }
done
[[ -f "${MCP_ENTRY}" ]] || { echo "ERRO: servidor MCP não encontrado em ${MCP_ENTRY}" >&2; exit 1; }
[[ -x "${TSX}" ]] || { echo "ERRO: dependências não instaladas. Rode 'npm install' antes." >&2; exit 1; }

mkdir -p "${AGENTS_DIR}" "${SKILLS_DIR}"

# ===========================================================================
# 1. Skills
# ===========================================================================
for s in "${SKILLS[@]}"; do
  rm -rf "${SKILLS_DIR:?}/${s}"
  cp -R "${REPO_DIR}/.claude/skills/${s}" "${SKILLS_DIR}/${s}"
  echo "✓ Skill instalada em ${SKILLS_DIR}/${s}"
done

# ===========================================================================
# 2. Agente
# ===========================================================================
for a in "${AGENTS[@]}"; do
  cp "${REPO_DIR}/.claude/agents/${a}.md" "${AGENTS_DIR}/${a}.md"
  echo "✓ Agente instalado em ${AGENTS_DIR}/${a}.md"
done

# ===========================================================================
# 3. Credencial: o login dos scripts precisa saber qual é a planilha de investimentos
# ===========================================================================
if [[ ! -f "${TOKEN_FILE}" ]] || ! grep -q '"investments"' "${TOKEN_FILE}"; then
  echo "  ! O MCP ainda não sabe qual é a planilha de investimentos. Escolha-a no app e rode:"
  echo "      npm run auth:login -- --investimentos <ID da planilha>"
fi
if [[ -d "${LEGACY_CONFIG_DIR}" ]]; then
  echo "  ! ${LEGACY_CONFIG_DIR} é da época da service account e não é mais lido; pode apagar."
fi

# ===========================================================================
# 4. Servidor MCP (somente leitura)
# ===========================================================================
if command -v claude >/dev/null 2>&1; then
  claude mcp remove "${MCP_NAME}" -s user >/dev/null 2>&1 || true
  claude mcp add "${MCP_NAME}" -s user -- "${TSX}" --tsconfig "${MCP_TSCONFIG}" "${MCP_ENTRY}" >/dev/null
  echo "✓ Servidor MCP registrado: ${MCP_NAME} (escopo user)"
else
  echo "  ! CLI 'claude' não encontrado no PATH. Registre o MCP à mão:"
  echo "      claude mcp add ${MCP_NAME} -s user -- ${TSX} --tsconfig ${MCP_TSCONFIG} ${MCP_ENTRY}"
fi

echo
echo "Pronto. Reinicie o Claude Code para carregar as skills, o agente e o servidor MCP."
echo
echo "  Skills:  ${SKILLS[*]}"
echo "  Agente:  ${AGENTS[*]}"
echo "  MCP:     ${MCP_NAME} — portfolio_summary · positions · asset · trades · performance · evolution"
echo
echo "  App (finanças, investimentos e visão geral):  cd ${REPO_DIR} && npm run dev"
