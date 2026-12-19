# Fronteira de autonomia da MAMI (#692)

> **PROPOSTA v1 da turma, aguardando a palavra final de Welder.** Não concede permissões nem altera as regras em vigor.

O módulo [fronteira.mjs](../../scripts/mami/fronteira.mjs) aplica a classificação em memória. Os [testes](../../scripts/mami/fronteira.test.mjs) conferem as tabelas e simulam falhas.

Classifique cada ação separadamente. Por exemplo, preparar uma campanha cabe à turma, decidir a promoção cabe à dona e aprovar a verba e a publicação cabe a Welder. Separe essas decisões em tarefas e declare as dependências. Uma permissão de dev nunca libera produção ou arquivo restrito.

**Categoria desconhecida com ID válido fica bloqueada até entrar na lista.** A classificação é `so-welder`, com `conhecida: false`. Welder recebe o pedido de classificação. Mesmo uma autorização explícita não libera uma categoria desconhecida.

Nesta proposta, adicionar uma dependência nova (`nova-dependencia`) e fazer deploy em staging (`deploy-staging`) ficam fora da lista, como `so-welder` até classificação. Consultar logs de produção, mesmo sem dados pessoais, exige a parada `producao`. Qualquer acesso a dados pessoais de clientes também exige `dados-cliente`, inclusive na rotina.

Um implementador por fatia, sem colisão. A revisão cruzada tem um único chefe de outro fornecedor. Continuam valendo os controles de reserva, CI e revisão.

## Autônomo

| ID | Descrição | Classe | Item de parada |
|---|---|---|---|
| `triagem` | Criar ou editar issues e fazer triagem de etiquetas | autonomo | — |
| `implementar` | Implementar código, documentação e testes em branch nova de dev | autonomo | — |
| `revisar` | Abrir PR em rascunho e comentar revisões | autonomo | — |
| `corrigir` | Corrigir falhas de CI e achados de revisão | autonomo | — |
| `merge-dev` | Fazer merge em dev com CI verde e zero bloqueantes do chefe no head exato | autonomo | — |
| `encerrar` | Fechar issue com aceite comprovado e liberar reserva | autonomo | — |
| `despachar` | Escolher implementador e chefe, despachar e redespachar dentro do travessão | autonomo | — |
| `regressao` | Reverter ou corrigir regressão em dev | autonomo | — |
| `registrar` | Documentar decisão já tomada sem criar decisão nova | autonomo | — |
| `preparar` | Preparar arte, texto ou pacote sem publicar | autonomo | — |
| `observar` | Consultar logs e métricas de dev ou staging sem dados pessoais | autonomo | — |
| `dependencia` | Atualizar dependência existente em dev com CI e revisão | autonomo | — |
| `propor` | Propor mudanças na fronteira, lista de parada ou política do travessão | autonomo | — |

## Só-Welder

| ID | Descrição | Classe | Item de parada |
|---|---|---|---|
| `producao` | Atuar em produção ou master, inclusive promover dev e consultar logs de produção sem dados pessoais | so-welder | producao |
| `arquivo-restrito` | Alterar arquivo restrito ou workflow | so-welder | arquivo-restrito |
| `secret-permissao` | Alterar secret, permissão ou credencial, ou conectar conta | so-welder | secret-permissao |
| `custo` | Autorizar gasto, plano, compra, conta paga ou orçamento de Ads | so-welder | custo |
| `publicar` | Publicar ou enviar mensagem externa em nome da loja ou a cliente | so-welder | — |
| `dados-cliente` | Acessar, exportar ou compartilhar dados pessoais de clientes | so-welder | — |
| `destrutiva` | Executar ação irreversível fora de dev, apagar dados, repositório ou branch protegida ou fazer migração destrutiva | so-welder | — |
| `governanca` | Aprovar mudança da fronteira, lista de parada ou política do travessão | so-welder | — |
| `juridico` | Aceitar termos, criar conta pela loja ou por Welder ou tratar de contrato, jurídico, CNPJ ou banco | so-welder | — |
| `produto` | Decidir sobre produto com custo ou risco comercial relevante sem outra regra específica | so-welder | — |

## Só-dona

| ID | Descrição | Classe | Item de parada |
|---|---|---|---|
| `politica-loja` | Definir preço à vista, promoção, sortimento e operação física da loja | so-dona | politica-loja |

**Só-dona nunca entra na fila de Welder.** A dona decide a política da loja.

## Pacote assíncrono único

A proposta é reunir as perguntas uma vez por rodada. Cada pendência tem `id`, `categoria`, `pergunta`, `recomendacao` e `impactoSeEsperar` em texto não vazio. IDs e categorias não admitem espaços nas pontas. Se houver, informe `prazo` em ISO 8601 com fuso e `head` como SHA de 40 dígitos hexadecimais. O contexto pode fornecer `geradoEm` no mesmo formato temporal.

`montarPacoteAssincrono` devolve versão (`versao`), total, grupos separados (`grupos.welder` e `grupos.dona`) e erros. Um ID repetido exclui todas as suas ocorrências, mesmo entre grupos. Duplicatas, entradas inválidas e questões autônomas vão para `erros`. A turma resolve estas últimas. Categorias desconhecidas com identificador válido recebem uma marca no grupo Welder. Cada grupo segue o instante do prazo, depois o ID em ordem lexical. Sem prazo fica por último.

`formatarPacote` usa numeração pinça com grupos fixos e omite grupos vazios. Se informado, `geradoEm` aparece no cabeçalho. Sem itens, o texto indica “sem pendências”. Grupo ou item inválido resulta em “Pacote inválido”. Todos os horários ISO exigem Z ou fuso entre −12:00 e +14:00. Exemplo de uma rodada com duas decisões independentes.

```md
### 1 Welder
**1.1** [arte] Publicar a arte?
- Recomendação — Usar a versão revisada.
- Impacto de esperar — Adia a divulgação.
### 2 Dona
**2.1** [mix] Manter o sortimento?
- Recomendação — Conferir o estoque.
- Impacto de esperar — Adia a reposição.
```

## Quando a aprovação expira

1. Passe a `fallbackAprovacaoExpirada` tarefas com ID único, categoria ou item de parada, autorização quando existir e `dependeDe` com IDs do lote. IDs inválidos e todas as ocorrências de IDs ambíguos ficam em `erros`. Dependências ausentes ou inválidas estacionam a tarefa.
2. Para avaliar autorizações ou pedir classificação, informe `contexto.agora` (Date ou ISO com fuso) e o head atual quando aplicável. Para os itens da [lista #674](../../scripts/mami/parada.mjs), exige-se `autorizado === true` de `avaliarAutorizacao`, inclusive quando o item vem só da categoria. Campos conflitantes bloqueiam. Para categorias humanas adicionais, a proposta exige `tipo` igual a `explicita`, `quem` correspondente, `escopo` igual à categoria e `quando ≤ agora < expiraEm` com fuso. Nessas categorias adicionais, se a tarefa, a autorização ou o contexto informar `head`, autorização e contexto devem trazer o mesmo SHA hexadecimal de 40 caracteres. O da tarefa, quando presente, também deve coincidir.
3. Sem autorização válida, a frente fica `estacionada-aguardando-pacote`. Silêncio ou timeout nunca aprova. A saída `pacote` contém os IDs que precisam de decisão ou classificação. No próximo pacote, recupere a categoria pelo ID da tarefa ou pelo item da tabela e complete a pergunta, a recomendação e o impacto. Corrija conflitos antes de encaminhar. Não dispare outro card na hora.
4. Em `estacionar`, consulte ID, motivo e estado. Falhas de estrutura ou contexto vão para `erros` e `estacionada-erro`. Isso inclui ausência de categoria e item, categoria malformada, item desconhecido ou conflitante, relógio ausente ou inválido ao avaliar autorização ou pedir classificação, dependência inválida ou ausente e ciclo. O erro se propaga aos dependentes diretos e transitivos e prevalece sobre qualquer pendência humana, excluindo esses IDs do pacote. Dependentes bloqueados apenas por decisão ou classificação ficam em `estacionada-aguardando-pacote`. Só depender de uma aprovação não gera outra pergunta. As demais frentes seguem em `executar`, com pré-requisitos primeiro. Reavalie o lote após a resposta.

## Integração futura

O [contrato #691](../mami/contrato-despacho.md) continua responsável pelo ciclo e pelo escalonamento. Esta fatia não altera filas ou despachante (#704), nem avalia quórum, CI, gate ou merge (#693). A proposta não executa ações, persiste dados ou envia mensagens.

**Follow-up de fiação da fronteira no coordenador (#704 e #693)** — aplicar o fallback antes do despacho, enriquecer os IDs no próximo pacote, encaminhar cada grupo ao responsável e revalidar o head no gate antes do merge.

## Mapa do aceite

| Critério | Evidência no módulo e nos testes |
|---|---|
| Classificação total | `validarFronteira` e `classificarCategoria` com cobertura exata, sincronia das tabelas e desconhecida bloqueada |
| Pacote único | `montarPacoteAssincrono` e `formatarPacote` com grupos, isolamento de erros, ordenação e pinça |
| Continuidade após expiração | `fallbackAprovacaoExpirada` com teste de caos, dependência transitiva, ciclo, silêncio e retomada autorizada |
