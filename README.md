# Integração Site → Kommo (via Vercel)

Backend serverless que recebe os leads do formulário do site e cria automaticamente um Contato + Lead no Kommo, com tag de origem ("Google Ads", "Facebook Ads" ou "Site") e uma nota contendo os UTMs.

## Estrutura

```
vercel-project/
├── api/
│   └── lead.js        ← função serverless (Node.js)
├── vercel.json        ← configuração da Vercel
├── .env.example       ← modelo das variáveis de ambiente
└── README.md          ← este arquivo
```

## Passo 1 — Coletar os dados do Kommo (10 min)

### 1.1) Gerar o Long-Lived Token

1. Abra: `https://institutoodontologico11904.kommo.com`
2. Vá em **⚙️ Configurações → Integrações**
3. Clique na integração que você já criou: **"Make - Formulário Site"** (ou crie uma nova chamada "Site IOG" se preferir)
4. Aba **"Chaves e escopos"**
5. Clique em **"Gerar token de longa duração"**
6. **COPIE O TOKEN** — ele só aparece uma vez. Salve no Bloco de Notas.

### 1.2) Descobrir o Pipeline ID

1. No Kommo, vá em **Leads**
2. Selecione o pipeline do comercial
3. Olhe a URL no navegador. Vai estar algo como:
   ```
   https://institutoodontologico11904.kommo.com/leads/pipeline/7654321/
   ```
4. O número `7654321` é o **Pipeline ID**. Anote.

### 1.3) Descobrir o Status ID (estágio inicial)

Esse é mais escondido. Use um destes caminhos:

**Caminho A (mais fácil — pela URL ao filtrar):**
1. No pipeline, clique no estágio "Novo lead" para filtrar
2. A URL muda para algo como: `.../leads/pipeline/7654321/?filter[statuses][0][pipeline_id]=7654321&filter[statuses][0][status_id]=12345678`
3. O número após `status_id=` é o **Status ID**

**Caminho B (via API — terminal):**
Cole no terminal (substituindo o token):
```bash
curl -H "Authorization: Bearer SEU_TOKEN_AQUI" \
  https://institutoodontologico11904.kommo.com/api/v4/leads/pipelines
```
A resposta mostra todos os pipelines e seus estágios com IDs.

### 1.4) (Opcional) Responsible User ID

Se você quiser que TODOS os leads caiam para um vendedor específico (em vez de distribuição automática):

```bash
curl -H "Authorization: Bearer SEU_TOKEN_AQUI" \
  https://institutoodontologico11904.kommo.com/api/v4/users
```

Anote o `id` do usuário responsável. Se quiser distribuição automática, deixe esta variável vazia.

## Passo 2 — Deploy na Vercel (10 min)

### 2.1) Criar conta na Vercel

Acesse [vercel.com](https://vercel.com) → Sign Up (use sua conta Google ou GitHub).

### 2.2) Fazer o deploy do projeto

**Opção mais simples — sem Git, via interface web:**

1. No dashboard da Vercel, clique em **"Add New… → Project"**
2. Escolha a opção **"Browse all templates"** ou **"Import"**
3. Como alternativa, instale a CLI da Vercel localmente:
   ```bash
   npm install -g vercel
   ```
4. No seu computador, vá para a pasta `vercel-project/` e rode:
   ```bash
   cd vercel-project
   vercel login
   vercel
   ```
5. Responda as perguntas do CLI (use as opções padrão; nome do projeto: `iog-leads`)
6. Pronto — a Vercel vai te dar uma URL tipo `https://iog-leads.vercel.app`

**Opção alternativa — via Git (recomendada para produção):**

1. Crie um repositório no GitHub com o conteúdo de `vercel-project/`
2. Na Vercel, conecte ao GitHub e importe esse repo
3. Deploy automático em cada commit

### 2.3) Configurar variáveis de ambiente

No painel da Vercel:

1. Vá no projeto recém-criado
2. **Settings → Environment Variables**
3. Adicione uma a uma:

| Nome | Valor |
|---|---|
| `KOMMO_SUBDOMAIN` | `institutoodontologico11904` |
| `KOMMO_TOKEN` | (token gerado no passo 1.1) |
| `KOMMO_PIPELINE_ID` | (ID do passo 1.2) |
| `KOMMO_STATUS_ID` | (ID do passo 1.3) |
| `KOMMO_RESPONSIBLE_USER_ID` | (opcional — ID do vendedor) |
| `ALLOWED_ORIGIN` | `https://www.odontogaravelo.com.br` |

4. Após adicionar todas, vá em **Deployments → ⋮ no deploy mais recente → Redeploy** para que as variáveis entrem em vigor.

### 2.4) Anote a URL do endpoint

Sua URL final será:
```
https://iog-leads.vercel.app/api/lead
```

(Troque `iog-leads` pelo nome que você usou.)

## Passo 3 — Conectar o site (2 min)

No arquivo `index.html` do site, localize a linha:

```javascript
const MAKE_WEBHOOK_URL = 'https://hook.us2.make.com/COLE_SUA_URL_AQUI';
```

Substitua por:

```javascript
const LEAD_ENDPOINT = 'https://iog-leads.vercel.app/api/lead';
```

E na chamada `fetch`, troque `MAKE_WEBHOOK_URL` por `LEAD_ENDPOINT`. Suba o `index.html` para o servidor.

## Passo 4 — Testar

### Teste 1 — Via terminal (sem usar o site)

```bash
curl -X POST https://iog-leads.vercel.app/api/lead \
  -H "Content-Type: application/json" \
  -d '{
    "name": "TESTE INTEGRACAO CURL",
    "whatsapp": "62999999999",
    "email": "teste@iog.com.br",
    "utm_source": "google",
    "utm_campaign": "teste-implante",
    "gclid": "ABC123"
  }'
```

Resposta esperada: `{"ok":true,"lead_id":12345}`

No Kommo, deve aparecer um lead novo "Lead Site - TESTE INTEGRACAO CURL" com tag "Google Ads" e nota com os UTMs.

### Teste 2 — Via site

1. Acesse o site
2. Preencha o formulário com dados de teste
3. Envie
4. Veja o lead aparecer no Kommo em ~3 segundos

### Onde ver logs em caso de erro

Vercel → seu projeto → **Logs** (menu lateral) → você vê cada requisição com sucesso ou erro, incluindo a resposta exata do Kommo.

## Manutenção futura

- **Adicionar campos custom (UTMs no próprio lead):** edite `api/lead.js` na seção onde monta o `complexPayload` e adicione `custom_fields_values` ao Lead com os field IDs criados no Kommo.
- **Trocar token:** se o token expirar, gere novo no Kommo e atualize `KOMMO_TOKEN` na Vercel.
- **Distribuir entre vendedores:** remova `KOMMO_RESPONSIBLE_USER_ID` e configure regra de distribuição automática no pipeline do Kommo.
