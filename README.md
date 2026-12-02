<div align="center">

<img src="public/brand/logo.svg" alt="Mix Novidades" width="280" />

# Mix Webapp

**Comércio digital e gestão operacional para uma loja real de variedades em Boa Vista, Roraima.**

[Visitar a loja](https://www.mixnovidades.com) · [Issues](https://github.com/WelderBM/mix-webapp/issues) · [English](#english-version)

![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![React 19](https://img.shields.io/badge/React-19-20232a?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-12-FFCA28?logo=firebase&logoColor=black)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)

**Em produção · Evolução contínua**

</div>

## Sobre o projeto

A Mix Novidades é uma loja de variedades, presentes e artigos para festas. O Mix Webapp conecta a experiência de compra online ao atendimento da loja física, respeitando a venda consultiva e a personalização de produtos.

Mais do que uma vitrine, o sistema reúne catálogo, montagem de produtos, pedidos e ferramentas administrativas para apoiar a operação cotidiana. O objetivo é reduzir atrito entre a escolha do cliente e o atendimento, mantendo as decisões comerciais sob controle da loja.

## Funcionalidades

| Área | Recursos |
| --- | --- |
| Loja digital | Catálogo, categorias, páginas de produto, fitas, balões e Natura |
| Personalização | Montadores de laços e kits, com cálculo de preço e seleção de componentes |
| Pedidos | Carrinho, registro no Firestore, encaminhamento ao WhatsApp e acompanhamento sem login |
| Administração | Gestão de pedidos, produtos, inventário, configurações e vitrines |
| Operação de estoque | Importação de dados do estoque e controle de metragem de fitas abertas |
| Experiência web | Layout responsivo, manifesto PWA, metadados, sitemap e dados estruturados |

O catálogo digital está em evolução e não representa necessariamente todo o estoque físico. O atendimento confirma disponibilidade e condições de venda.

## Como funciona

```mermaid
flowchart LR
    A[Cliente] --> B[Catálogo e personalização]
    B --> C[Carrinho e checkout]
    C --> D[(Firestore: orders)]
    C --> E[WhatsApp da loja]
    D --> F[Painel administrativo]
    F --> D
    D --> G[Acompanhamento do pedido]
```

O checkout registra o pedido no Firestore e prepara a mensagem de WhatsApp para continuidade do atendimento. O painel administrativo acompanha os pedidos em tempo real, enquanto o cliente consulta o andamento em `/meu-pedido`. O fluxo não pressupõe pagamento online integrado.

## Stack tecnológica

| Camada | Tecnologias |
| --- | --- |
| Aplicação | Next.js 16 (App Router, Turbopack), React 19, TypeScript 5 |
| Interface | Tailwind CSS 4, shadcn/ui, Radix UI, Lucide, Framer Motion |
| Estado e validação | Zustand, Zod |
| Dados e autenticação | Firebase Firestore, Authentication e Storage |
| Testes | Vitest, Testing Library, TypeScript |
| Hospedagem e observabilidade | Vercel, Sentry, Vercel Analytics e Speed Insights |

## Estrutura do repositório

```text
src/
  app/          Rotas, páginas e endpoints
  components/   Componentes e interfaces
  hooks/        Hooks reutilizáveis
  lib/          Lógica e integrações
  providers/    Providers da aplicação
  store/        Estado compartilhado
  types/        Tipos e contratos
  test/         Infraestrutura de testes
public/         Recursos estáticos e identidade visual
scripts/        Ferramentas de desenvolvimento e operação
docs/           Documentação e decisões
.github/        Workflows e templates de colaboração
```

## Desenvolvimento local

Pré-requisitos: Node.js compatível com o Next.js 16, npm e acesso autorizado ao Firebase de staging.

```bash
git clone https://github.com/WelderBM/mix-webapp.git
cd mix-webapp
git checkout dev
npm ci
```

Copie [`.env.example`](.env.example) para `.env.local` e preencha as variáveis com a configuração do projeto Firebase **de staging**. Não use dados reais de produção em desenvolvimento e não versione credenciais.

```bash
npm run dev
```

Acesse [localhost:3000](http://localhost:3000).

### Validação

```bash
npx tsc --noEmit
npx vitest run
npm run build
```

Consulte o [AGENTS.md](AGENTS.md) para os critérios de validação de cada tipo de alteração. Scripts operacionais em `scripts/` podem acessar ou modificar dados; confira seus requisitos e ambiente antes de executá-los.

## Ambientes e entregas

| Branch / ambiente | Finalidade |
| --- | --- |
| `dev` | Branch principal de desenvolvimento; destino dos PRs |
| `master` | Release e produção, por promoção de `dev` |
| `preview/**` | Previews sob demanda |
| Staging | Firebase separado para desenvolvimento e validação |

A produção está disponível em [www.mixnovidades.com](https://www.mixnovidades.com). O CI do GitHub valida os PRs; a política de deploy e promoção está descrita no manual do agente.

## Colaboração e evolução

O projeto utiliza o GitHub como fonte compartilhada de contexto para o desenvolvimento humano e assistido por IA. Claude/Claude Code e ChatGPT/Codex trabalham em paralelo; Gemini/Antigravity integra um piloto de diversificação. A distribuição de responsabilidades está em avaliação, não é uma hierarquia definitiva.

| Documento | Finalidade |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Entrada e regras de trabalho dos agentes |
| [Manual do agente](docs/fluxo/manual-do-agente.md) | Fluxo operacional e técnico |
| [Registro de decisões](docs/decisoes.md) | Decisões vigentes do proprietário |
| [Passagens de sessão](docs/sessoes/) | Continuidade entre sessões |
| [Prioridade](docs/fluxo/prioridade.md) | Critérios de seleção de trabalho |
| [Issues e backlog](https://github.com/WelderBM/mix-webapp/issues) | Demandas, prioridades e evolução |
| [Organização dos agentes](https://github.com/WelderBM/mix-webapp/issues/562) | Propostas e piloto de colaboração |

As próximas entregas são acompanhadas nas issues, evitando manter um roadmap paralelo desatualizado no README.

## Autoria

Desenvolvido por [Welder Barroso de Melo](https://github.com/WelderBM).

[Portfólio](https://welderbarroso.dev) · [LinkedIn](https://linkedin.com/in/welder-barroso-37b654207)

---

## English version

**Mix Webapp** is a full-stack digital commerce and operations platform built for Mix Novidades, a real variety and gift store in Boa Vista, Brazil.

It connects product discovery and customization to the store's consultative sales process. Customers browse products, build customized items, submit orders and continue the conversation through WhatsApp. Staff manage orders, catalog, inventory and store settings through an administrative interface, and customers can track their orders without signing in.

The application uses Next.js 16, React 19, TypeScript, Firebase, Zustand, Tailwind CSS, shadcn/ui and Vitest, with Vercel deployment and Sentry monitoring.

Development takes place on `dev`, with `master` reserved for production releases. Local development must use the separate staging Firebase project. See [local setup](#desenvolvimento-local) and [AGENTS.md](AGENTS.md) for the workflow. The GitHub [issues](https://github.com/WelderBM/mix-webapp/issues) are the source of truth for planned work.

[Live website](https://www.mixnovidades.com) · [Developer portfolio](https://welderbarroso.dev)
