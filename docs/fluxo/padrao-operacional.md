# Padrão operacional da turma (MAMI)

O objetivo é manter a fila da Mix avançando, preservar a cota dos agentes e chamar Welder quando a decisão depender dele.

A versão, a cadência máxima de reconciliação, a data de reavaliação e os passos com seus donos e prazos vivem exclusivamente no [JSON versionado](padrao-operacional.json). Este texto serve à leitura humana. Alterar só a prosa não muda a decisão do validador.

## Início de ciclo

Antes de despachar trabalho, releia o padrão, execute o comando abaixo na raiz do repositório e registre a releitura e o resultado na issue do ciclo.

```sh
node scripts/mami/padrao-operacional.mjs validar
```

O [despachante](../mami/despachante.md) revalida o texto integral enviado em `padraoTexto` a cada ciclo. Registre a versão e o SHA-256 do relatório na issue. Sem o texto, o despacho fica bloqueado.

Se a validação falhar, inclusive por vencimento, suspenda novos despachos e escale o problema antes de retomar.

## Regras vivas

- Abra a issue com escopo e aceite antes de começar. Reserve cada fatia para um único implementador.
- Faça revisão cruzada com um único revisor-chefe de outro fornecedor. Mudanças de regra ou arquitetura exigem aprovação de dois dos três fornecedores e nenhum achado bloqueante ou importante.
- Integre em `dev` com CI verde e sem bloqueantes. Confira o head exato a cada novo commit.
- Produção, `master` e arquivos restritos exigem autorização explícita de Welder no head exato. Silêncio não autoriza ações reservadas, inclusive custos e credenciais.
- Monitore a cota, reconcilie a fila dentro do intervalo definido no JSON e comunique mudanças de estado. Mantenha os itens independentes em andamento.
