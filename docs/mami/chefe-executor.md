# Executor isolado do revisor-chefe (#783)

Publica o parecer real (rubrica `#675`) e o veredito estruturado do revisor-chefe no PR autenticando como a GitHub App dedicada `mami-chefe-mix` (ID `6256093`, instalada só neste repositório), sem expor a chave privada a workflows de PR ou código de branches externas.

## Desenho de segurança

- **Workflow restrito** (`.github/workflows/mami-chefe-executor.yml`): aceita somente `workflow_dispatch`, com permissão mínima no `GITHUB_TOKEN` (`contents: read`; toda escrita em PR e comentário usa exclusivamente o token de instalação da App) e grupo de concorrência por PR (`cancel-in-progress: false` evita interromper a execução em curso, mas não forma fila — ver seção de idempotência).
- **Script sempre da branch padrão**: o checkout usa `ref: ${{ github.event.repository.default_branch }}` (`dev`) com `persist-credentials: false`; nunca executa código do PR.
- **Chave isolada em GitHub Environment**: o job declara `environment: mami-chefe`, onde `MAMI_CHEFE_PRIVATE_KEY` vive exclusivamente como **environment secret** (nunca repository secret) com *deployment branch policy* restrita a `dev`. Em defesa em profundidade, `scripts/mami/chefe-executor.mjs` falha fechado se `GITHUB_REF !== refs/heads/<branch padrão>` antes de qualquer uso da chave ou chamada de API.
- **Token efêmero estreito e sigilo real**: o script assina um JWT RS256 curto (`iat: agora-60`, `exp: agora+540`) e troca por um installation access token restrito somente a este repositório e às permissões `contents: read`, `pull_requests: write` e `issues: write`. Chave privada (mascarada pelo runner), JWT e token efêmero nunca são impressos em logs ou erros; o script também não imprime o parecer, mas no GitHub Actions o texto de `PARECER` aparece no bloco `env:` do log do run (é texto do despacho/revisão, não segredo).
- **Validação fail-closed**: exige PR aberto com base `dev`, `head.sha` exato (re-checado imediatamente antes de publicar), lista de commits completa sem truncamento, `primeiro_votante` obrigatório sem conflito com `chefe`, e independência do chefe contra autor do PR, autores/committers de commits e trailers `Co-authored-by` (com ou sem espaço inicial, checando nome e e-mail contra chefe e bot pela mesma regra de `conflitaIdentidade` do `scripts/mami/gate.mjs`).
- **Um veredito por SHA, sem supersessão**: o executor recusa publicar um novo `request_id` se já existe comentário de veredito ou review da App para o mesmo SHA (bloqueante, aprovadora ou malformada; re-voto legítimo exige novo commit/SHA). No `scripts/mami/gate.mjs`, um veredito bloqueante (`bloqueantes > 0` ou `importantes > 0`) no mesmo SHA — inclusive em review órfã sem comentário — nunca é sobrescrito por voto posterior; review órfã sem comentário no SHA, comentário de veredito malformado da App ou múltiplos vereditos aprovadores distintos no mesmo SHA ficam pendentes.
- **Chefe rotativo no gate**: `scripts/mami/gate.mjs` aceita `MAMI_CHEFE` como valor único ou allowlist separada por vírgula (`claude-code,agy-gemini,codex`), validando conflitos contra `voto.chefe` (o chefe real que assinou o voto), exigindo `primeiro_votante` válido sem conflito com `voto.chefe` e conferindo o vínculo estruturado `mami-execucao-dados` da review contra o voto.

## Fluxo passo a passo

1. A catraca despacha a revisão para um revisor-chefe fora da família do implementador (`claude-code`, `agy-gemini` ou `codex`) com um `request_id` único.
2. O chefe produz o parecer real segundo a rubrica `#675` e contabiliza `bloqueantes`, `importantes` e `menores`.
3. O despacho aciona `mami-chefe-executor.yml` via `workflow_dispatch` na branch padrão (`dev`).
4. O executor valida entradas (`chefe`, `primeiro_votante` sem conflito com `chefe`, `sha`, `request_id`, contagens e `parecer`), PR, commits, independência, ausência de veredito prévio no mesmo SHA e idempotência, re-checa o `head.sha` e publica como `mami-chefe-mix[bot]`:
   - primeiro uma review `COMMENT` no commit exato (`commit_id = sha`) cuja 1ª linha é `mami-execucao: <request_id>`, a 2ª linha é `mami-execucao-dados: {"chefe":...,"primeiro_votante":...,"bloqueantes":...,"importantes":...,"menores":...,"sha":...,"request_id":...}`, seguida do parecer;
   - em seguida o comentário `mami-veredito-chefe: {"chefe":...,"primeiro_votante":...,"rubrica":"#675","bloqueantes":...,"importantes":...,"menores":...,"sha":...,"request_id":...,"review_id":...}`.
5. Os eventos `pull_request_review` e `issue_comment` da App disparam automaticamente `mami/gate`, que reavalia o PR e atualiza o check `mami/gate`.

## Como despachar

> O workflow só pode ser despachado depois que este PR for mergeado em `dev` (branch padrão), e a chave estiver no environment `mami-chefe`.

```bash
gh workflow run mami-chefe-executor.yml --ref dev \
  -f pr=785 \
  -f sha=0123456789abcdef0123456789abcdef01234567 \
  -f chefe=agy-gemini \
  -f primeiro_votante=claude-code \
  -f request_id=req-785-20261217-01 \
  -f bloqueantes=0 \
  -f importantes=0 \
  -f menores=0 \
  -f parecer="Parecer #675: revisão concluída sem bloqueantes ou importantes."
```

## Idempotência e retry

- **Mesmo `request_id` + mesmo `sha` + mesmos dados/parecer**: se review e comentário já estão publicados e íntegros (incluindo a linha `mami-execucao-dados`), o executor registra `já publicado` e termina com sucesso sem postar nada de novo.
- **Falha parcial anterior (review órfã)**: se a review da App com `mami-execucao: <request_id>` existe no mesmo `sha`, é a **última review da App no PR**, tem `mami-execucao-dados` idêntico em todos os campos (`chefe`, `primeiro_votante`, `bloqueantes`, `importantes`, `menores`, `sha`, `request_id`) e o mesmo parecer, mas sem o comentário de veredito, o executor reusa o `review_id` existente e publica apenas o comentário. Se a órfã não for a última review da App ou qualquer campo/parecer divergir, falha fechado sem publicar.
- **Divergência ou supersessão**: reusar um `request_id` em outro `sha`, alterar qualquer campo/contagem/parecer, ou tentar publicar um novo `request_id` sobre um `sha` que já possui comentário de veredito ou review da App (íntegra ou malformada) falha fechado sem sobrescrever.
- **Concorrência (`concurrency`)**: `cancel-in-progress: false` protege a execução já em andamento, mas o GitHub Actions não forma fila (mantém no máximo 1 execução ativa e 1 pendente no grupo; um 3º despacho concorrente cancela o despacho pendente). Se um despacho pendente for cancelado, basta redespachar com o mesmo `request_id` — a idempotência cobre o retry com segurança.

## Resíduo nomeado

- Apenas quem tem permissão de escrita no repositório consegue disparar `workflow_dispatch`, e o ator fica registrado no histórico do run.
- A App `mami-chefe-mix` atesta a **publicação controlada pelo executor**, não a autoria real do parecer: a prova de que o texto veio do despacho real pela catraca permanece fora do GitHub.
- `actions/checkout@v4` permanece referenciado por tag (sem pin por SHA imutável), alinhado aos demais workflows do repositório até que haja política e fonte verificada de pinagem de actions.
- O conteúdo de `PARECER` aparece no bloco `env:` do log do run no GitHub Actions por ser entrada do despacho (texto público de revisão, não segredo); a chave privada permanece mascarada pelo runner e nunca é impressa pelo script.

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
