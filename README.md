# Cliente 360

Portal com a ficha de cada cliente: satisfação (NPS e pós-venda, importados da planilha de pesquisas), radar de saída e termômetros preenchidos pela equipe. Também mostra uma carteira com mapa de calor e filtros.

## O que tem

- **Ficha do cliente.** O PAM abre a ficha pelo link `https://<servidor>/cliente/<código PAM>`. Quem não está logado entra e cai direto na ficha.
- **Satisfação.**
  - NPS: média do ano mais recente, com o histórico de todos os anos.
  - Pós-venda: a última nota e a média do ano.
  - As duas vêm só da importação e não são editáveis.
- **Radar de saída.** Sete sinais configuráveis, cada um com observação. Para desmarcar um sinal é preciso dar um motivo, que fica no histórico.
- **Termômetros.**
  - Risco, perfil, reuniões, atendimento, retorno, reclamação recente, segmento e observação qualitativa.
  - O admin pode criar novos termômetros, opções e cores.
  - Cada opção pode ter um texto de "como atender".
- **Histórico.** Toda alteração fica registrada com o valor anterior e o novo, quem alterou, quando e o motivo.
- **Carteira.**
  - Indicadores no topo e filtros que ficam na URL: empresa, saúde, radar, NPS, ficha incompleta e cada termômetro.
  - Mapa de calor com todos os clientes, ordenável por qualquer coluna, com 10, 30, 50 ou 100 clientes por página.
  - Botão **Exportar Excel**: todos os clientes filtrados, na ordem do painel, com as mesmas cores, as razões sociais e o link de cada ficha.
  - A coluna **Preenchida** mostra quanto da ficha está preenchido: termômetros preenchidos ÷ termômetros que contam para a ficha completa.
  - Na ficha, é possível navegar para o anterior e o próximo da lista filtrada.
- **Importação da planilha** (.xlsx exportado do sistema de pesquisa):
  - O tipo de pesquisa vem do nome: "Anual" vira NPS, "Pós Vendas" vira pós-venda, as demais não são importadas.
  - A empresa (Rui Cadete, BKP, DPI, STX) também vem do nome da pesquisa, pelas palavras-chave.
  - O cliente é identificado pela razão social. Um grupo ou franquia tem várias razões sociais ligadas a uma única ficha.
  - Cada nome aparece com uma situação: reconhecido, parecido (confirmar) ou não encontrado (criar, vincular ou ignorar).
  - Reimportar o mesmo arquivo não duplica respostas.
  - **E-mail, telefone e IP da planilha não são lidos nem guardados** (LGPD).
- **Admin.** Cadastro de clientes (código PAM, empresas, razões sociais), usuários, termômetros, sinais e limites de cor, e palavras-chave das empresas.

## Perfis

| Perfil | Pode |
| --- | --- |
| Admin | Tudo, inclusive cadastros e configuração |
| Gestor | Preencher as fichas e importar pesquisas |
| Colaborador | Preencher as fichas (termômetros e radar) |

Quem atende cada cliente não fica neste sistema: essa informação já está no PAM.

O login é por e-mail e senha. Com "manter conectado", a sessão dura 24 h, mesmo fechando o navegador (configurável por `SESSION_REMEMBER_HOURS`); sem isso, acaba ao fechar o navegador (no máximo 12 h). O SSO (Microsoft/Google) fica para a fase 2.

## Lógica de cores

- Verde = bom, amarelo = atenção, vermelho = agir, azul = só informa.
- Fundo claro com texto escuro da mesma cor.
- **Notas de 0 a 10:** 9–10 verde, 7–8 amarelo, 0–6 vermelho. Os limites são configuráveis.
- **NPS da carteira:** % promotores − % detratores.
- **Radar:** amarelo a partir de 1 sinal, vermelho a partir de 3. Os limites são configuráveis.
- **Saúde do cliente:** a pior cor entre NPS, pós-venda, radar e os termômetros marcados como "entra na saúde" (por padrão, nenhum).
- **Risco do negócio** é sobre o próprio cliente (perfil tributário específico, operação arriscada etc.), não sobre o risco de ele sair da carteira; por isso não entra na saúde. O risco de saída é o radar.
- **Atendimento**, perfil, reuniões e segmento são informativos (azul).

## Rodar localmente

Requer Node 22.13 ou mais recente (usa o SQLite embutido do Node).

```bash
npm install
```

```bash
npm run seed
```

```bash
npm run dev
```

- `npm run seed` cria o banco com dados **fictícios**.
- `npm run dev` sobe a API na porta 3002 e o front em http://localhost:5174.
- Login de demonstração: `admin@empresa.com` / `admin123`. Também há `ana@demo.com`, `bruno@demo.com` e `carla@demo.com`, todos com a senha `demo1234`.

Testes e verificação de tipos:

```bash
npm test
```

```bash
npm run typecheck
```

## Deploy (Fly.io)

```bash
fly apps create clientes360
```

```bash
fly volumes create data --region gru --size 1
```

```bash
fly secrets set ADMIN_EMAIL=voce@empresa.com ADMIN_PASSWORD='uma-senha-forte'
```

```bash
fly deploy
```

- O banco fica em `/data/app.db`, com backup diário em `/data/backups` (mantém os últimos 7).
- Em produção, o servidor não sobe sem `ADMIN_PASSWORD` enquanto não houver um administrador.

### Domínio próprio (depois)

O sistema começa em `https://clientes360.fly.dev`. Para passar a `clientes360.rcmais.com`:

```bash
fly certs add clientes360.rcmais.com
```

1. No DNS do `rcmais.com`, crie os registros que esse comando indicar (em geral um CNAME `clientes360` → `clientes360.fly.dev`).
2. Confira com `fly certs show clientes360.rcmais.com` até o certificado ficar pronto.
3. Só então exporte a carteira em Excel **acessando pelo domínio novo**: os links das fichas saem com o endereço usado no acesso. São esses links que vão para o PAM.

## Dados

Este repositório é público: **nunca** commite a planilha real nem dados de clientes. O `.gitignore` já ignora `*.xlsx` e o banco (`data/`). Os testes usam apenas planilhas fictícias geradas no próprio teste.
