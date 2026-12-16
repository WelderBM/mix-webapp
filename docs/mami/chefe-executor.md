# Executor isolado do revisor-chefe (#783)

Publica o parecer real (rubrica `#675`) e o veredito estruturado do revisor-chefe no PR autenticando como a GitHub App dedicada `mami-chefe-mix` (ID `6256093`, instalada só neste repositório), sem expor a chave privada a workflows de PR ou código de branches externas.

## Desenho de segurança

- **Workflow restrito** (`.github/workflows/mami-chefe-executor.yml`): aceita somente `workflow_dispatch`, com permissões mínimas (`contents: read`, `pull-requests: write`, `issues: write`) e fila por PR (`concurrency` sem cancelamento no meio da publicação).
- **Script sempre da branch padrão**: o checkout usa `ref: ${{ github.event.repository.default_branch }}` (`dev`) com `persist-credentials: false`; nunca executa código do PR.
- **Chave isolada em GitHub Environment**: o job declara `environment: mami-chefe`, onde `MAMI_CHEFE_PRIVATE_KEY` vive exclusivamente como **environment secret** (nunca repository secret) com *deployment branch policy* restrita a `dev`. Em defesa em profundidade, `scripts/mami/chefe-executor.mjs` falha fechado se `GITHUB_REF !== refs/heads/<branch padrão>` antes de qualquer uso da chave ou chamada de API.
- **Token efêmero estreito**: o script assina um JWT RS256 curto (`iat: agora-60`, `exp: agora+540`) e troca por um installation access token restrito somente a este repositório e às permissões `contents: read`, `pull_requests: write` e `issues: write`. Nenhum segredo (chave privada, JWT, token) nem o corpo do parecer é impresso em logs ou mensagens de erro.
- **Validação fail-closed**: exige PR aberto com base `dev`, `head.sha` exato (re-checado imediatamente antes de publicar), lista de commits completa sem truncamento e independência do chefe contra autor do PR, autores/committers de commits e trailers `Co-authored-by` (mesma regra de `conflitaIdentidade` do `scripts/mami/gate.mjs`).
- **Chefe rotativo no gate**: `scripts/mami/gate.mjs` aceita `MAMI_CHEFE` como valor único ou allowlist separada por vírgula (`claude-code,agy-gemini,codex`), validando conflitos contra `voto.chefe` (o chefe real que assinou o voto).

## Fluxo passo a passo

1. A catraca despacha a revisão para um revisor-chefe fora da família do implementador (`claude-code`, `agy-gemini` ou `codex`) com um `request_id` único.
2. O chefe produz o parecer real segundo a rubrica `#675` e contabiliza `bloqueantes`, `importantes` e `menores`.
3. O despacho aciona `mami-chefe-executor.yml` via `workflow_dispatch` na branch padrão (`dev`).
4. O executor valida entradas, PR, commits, independência e idempotência, re-checa o `head.sha` e publica como `mami-chefe-mix[bot]`:
   - primeiro uma review `COMMENT` no commit exato (`commit_id = sha`) cuja 1ª linha é `mami-execucao: <request_id>` seguida do parecer;
   - em seguida o comentário `mami-veredito-chefe: {"chefe":...,"rubrica":"#675","bloqueantes":...,"importantes":...,"menores":...,"sha":...,"request_id":...,"review_id":...}`.
5. Os eventos `pull_request_review` e `issue_comment` da App disparam automaticamente `mami/gate`, que reavalia o PR e atualiza o check `mami/gate`.

## Como despachar

> O workflow só pode ser despachado depois que este PR for mergeado em `dev` (branch padrão), e a chave estiver no environment `mami-chefe`.

```bash
gh workflow run mami-chefe-executor.yml --ref dev \
  -f pr=783 \
  -f sha=0123456789abcdef0123456789abcdef01234567 \
  -f chefe=agy-gemini \
  -f request_id=req-783-20261216-01 \
  -f bloqueantes=0 \
  -f importantes=0 \
  -f menores=0 \
  -f parecer="Parecer #675: revisão concluída sem bloqueantes ou importantes."
```

## Idempotência e retry

- **Mesmo `request_id` + mesmo `sha` + mesmos dados/parecer**: se review e comentário já estão publicados e íntegros, o executor registra `já publicado` e termina com sucesso sem postar nada de novo.
- **Falha parcial anterior**: se a review da App com `mami-execucao: <request_id>` existe no mesmo `sha` e com o mesmo corpo, mas sem o comentário de veredito, o executor reusa o `review_id` existente e publica apenas o comentário.
- **Divergência**: reusar um `request_id` em outro `sha`, ou com contagens/chefe/parecer diferentes do já publicado, falha fechado sem sobrescrever.

## Resíduo nomeado

- Apenas quem tem permissão de escrita no repositório consegue disparar `workflow_dispatch`, e o ator fica registrado no histórico do run.
- A App `mami-chefe-mix` atesta a **publicação controlada pelo executor**, não a autoria real do parecer: a prova de que o texto veio do despacho real pela catraca permanece fora do GitHub.

## Ação do Welder (ordem segura)

Execute os passos nesta ordem para não deixar nenhuma janela com secret acessível a branches:

1. Criar o environment `mami-chefe` em **Settings → Environments**.
2. Configurar **Deployment branches and tags** do environment `mami-chefe` para permitir **somente `dev`**.
3. Gerar uma chave privada nova na GitHub App `mami-chefe-mix`.
4. Colar a chave nova diretamente como **environment secret** `MAMI_CHEFE_PRIVATE_KEY` dentro do environment `mami-chefe` (nunca como repository secret e nunca em chat).
5. Apagar o repository secret antigo `MAMI_CHEFE_PRIVATE_KEY` e revogar a chave privada antiga na App `mami-chefe-mix`.
6. Definir a variável de repositório `MAMI_CHEFE=claude-code,agy-gemini,codex` para o chefe rotativo valer no `mami/gate` (enquanto for valor único, só aquele chefe passa).

### Opcional: *Required reviewers* no environment

O desenho padrão deixa `mami-chefe` **sem *required reviewer*** para não travar a automação. Se quiser aprovação manual antes de cada publicação de parecer, basta habilitar *Required reviewers* no environment `mami-chefe`, ciente do trade-off: ganha contenção humana por publicação, mas cada despacho fica pausado esperando clique manual.
