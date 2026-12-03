# Alinaka — loja online

Loja de personalizados em impressão 3D. React + Vite + Tailwind + Supabase.

## Rodar agora (sem configurar nada)

```bash
npm install
npm run dev
```

Abra http://localhost:5173. Sem Supabase, a loja roda em **modo local**: catálogo de exemplo e pedidos salvos só no navegador.
O painel de pedidos fica em `/painel`.

## Ligar o Supabase

1. Crie um projeto em supabase.com.
2. No **SQL Editor**, rode as migrations **em ordem**, uma de cada vez:
   | Arquivo | O que faz |
   |---|---|
   | `001_init.sql` | tabelas, RLS, `is_admin()` |
   | `002_seed_products.sql` | produtos iniciais (não sobrescreve os que já existem) |
   | `003_storage_produtos.sql` | bucket público `produtos` (fotos e modelos 3D do painel) |
   | `004_orcamento_imagens.sql` | bucket público `orcamentos` (imagens do formulário B2B) |
   | `005_referencias.sql` | bucket **privado** `referencias` (fotos dos clientes) e a função `create_order` |
   | `006_acompanhar_pedido.sql` | função `get_order_public` da página /acompanhar |
   | `007_avisos_n8n.sql` | tabela `settings` e aviso de pedido novo para o n8n (`pg_net`) |

   Sem a `005` o site não consegue criar pedidos (é ela que cria a `create_order`).
3. Em **Authentication → Users**, crie o usuário de vocês (e-mail e senha). Copie o UUID e rode:
   ```sql
   insert into admins (user_id) values ('UUID-DO-USUARIO');
   ```
4. Copie `.env.example` para `.env` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`
   (Project Settings → API).
5. `npm run dev` de novo. A faixa "Modo local" some.

## Editar produtos

Pelo painel: **/painel → Produtos**. Dá para criar, editar, ocultar e excluir produtos, subir fotos
(reduzidas automaticamente) e o modelo 3D (`.3mf` do Bambu Studio, `.stl` ou `.glb` — o painel simplifica
e converte para `.glb`). No modo local tudo fica salvo só no navegador.

`002_seed_products.sql` é só a carga inicial: ele não sobrescreve produtos que já existem no banco.

## Pagamento (Mercado Pago Checkout Pro)

Depois do pedido, a página `/pedido/:code` mostra **"Pagar agora — Pix ou cartão"**. O site manda só o código do pedido para a
edge function `mp-criar-preferencia`, que lê o pedido salvo pela `create_order` (o valor nunca vem do navegador), cria a
preferência e devolve o link do Mercado Pago. Quando o pagamento é aprovado, o Mercado Pago chama a `mp-webhook`, que confere
a assinatura, busca o pagamento na API do MP e marca o pedido como **pago**. Pedido com "envio para outra cidade" (frete a combinar)
não tem pagamento online: o cliente manda no WhatsApp e vocês respondem com o link.

### 1. Credenciais no Mercado Pago

1. Entre em https://www.mercadopago.com.br/developers com a conta da Alinaka → **Suas integrações → Criar aplicação**.
   Escolha pagamentos online / **Checkout Pro**.
2. Na aplicação, abra **Credenciais de teste** e copie o **Access Token** (para testar). Depois, em **Credenciais de produção**,
   copie o Access Token de produção (`APP_USR-...`). Esse token é secreto: só vai nos secrets do Supabase, nunca no front.
3. Na aplicação, abra **Webhooks → Configurar notificações**:
   - URL: `https://SEU-PROJETO.supabase.co/functions/v1/mp-webhook` (a mesma para teste e produção);
   - evento: **Pagamentos**;
   - salve e copie a **assinatura secreta**: ela é o `MP_WEBHOOK_SECRET`.
4. Parcelamento: a preferência limita as parcelas ao maior `max_installments` dos produtos do pedido. Se as parcelas devem sair
   **sem juros** para o cliente, configure o parcelamento sem juros na conta do Mercado Pago (senão o MP cobra juros do comprador).

### 2. Secrets e deploy das funções

```bash
supabase login
supabase link --project-ref SEU-PROJETO
supabase secrets set MP_ACCESS_TOKEN=APP_USR-... MP_WEBHOOK_SECRET=... SITE_URL=https://seu-dominio.com.br
# opcional (aviso de pedido pago no WhatsApp via n8n):
supabase secrets set N8N_WEBHOOK_URL=https://seu-n8n/webhook/alinaka N8N_WEBHOOK_SECRET=um-segredo-longo
supabase functions deploy mp-criar-preferencia --no-verify-jwt
supabase functions deploy mp-webhook --no-verify-jwt
```

`--no-verify-jwt` nas duas: a chave publishable do site não é um JWT, e o Mercado Pago não manda token do Supabase.
A segurança está dentro delas (a `mp-criar-preferencia` só aceita um código e lê tudo do banco; a `mp-webhook` exige a assinatura).
`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` já existem nas funções, não precisa criar.

`SITE_URL` é para onde o cliente volta depois de pagar (`SITE_URL/pedido/CODIGO`). Use o endereço publicado do site.

### 3. Testar

Com o Access Token **de teste**, faça um pedido, clique em pagar e use um comprador de teste (crie em **Contas de teste**
no painel de desenvolvedor). Ao aprovar, o pedido deve mudar para "Pago" no `/painel` em poucos segundos. Os logs ficam em
Supabase → Edge Functions → `mp-webhook` → Logs. Depois troque `MP_ACCESS_TOKEN` pelo de produção.

## Fotos de referência

Em produtos com "pede foto de referência" (caminhão, pet), o cliente envia até 3 fotos na página do produto. Elas são reduzidas no
navegador (2000 px, JPEG) e vão para o bucket **privado** `referencias`: ninguém de fora consegue ver nem listar. No `/painel`,
o card do pedido mostra as miniaturas por URL assinada (vale 1 hora; clique em "Atualizar" para renovar). A mensagem de WhatsApp
diz só quantas fotos foram enviadas, sem link. No modo local, o upload some e fica o aviso para mandar as fotos no WhatsApp.

## Acompanhar pedido

`/acompanhar` (link no header, no rodapé, na página do pedido e no fim da mensagem de WhatsApp): o cliente informa o número do
pedido e o WhatsApp da compra e vê a linha do tempo (Aguardando pagamento → Pago → Em produção → Pronto → Enviado/Entregue).
Sem login: a função `get_order_public` só responde quando o telefone bate e nunca devolve endereço, e-mail nem fotos.

## Avisos no WhatsApp (n8n + Evolution API)

O site não manda WhatsApp. Ele manda eventos para um webhook do n8n, e o fluxo do n8n envia a mensagem pela Evolution API.

| Evento | Quem dispara | Quando |
|---|---|---|
| `pedido_novo` | trigger no banco (`007_avisos_n8n.sql`, via `pg_net`) | logo depois de inserir o pedido |
| `pedido_pago` | edge function `mp-webhook` | quando o Mercado Pago aprova o pagamento |

Configurar a URL do `pedido_novo` (SQL Editor). Sem ela, o trigger não faz nada e nunca atrapalha o pedido:

```sql
insert into settings (key, value) values ('n8n_webhook_url', 'https://seu-n8n/webhook/alinaka')
  on conflict (key) do update set value = excluded.value;
-- opcional: o n8n confere o header x-alinaka-secret
insert into settings (key, value) values ('n8n_webhook_secret', 'um-segredo-longo')
  on conflict (key) do update set value = excluded.value;
```

O `pedido_pago` usa os secrets `N8N_WEBHOOK_URL` / `N8N_WEBHOOK_SECRET` da edge function (pode ser a mesma URL; separe pelo `type`).

**Formato** (POST, `Content-Type: application/json`, header `x-alinaka-secret` se configurado). Os dois eventos mandam a
linha inteira da tabela `orders`:

```json
{
  "type": "pedido_novo",
  "order": {
    "id": "6f1c…",
    "code": "ALN-261202-1001",
    "created_at": "2026-12-02T14:03:11.52+00:00",
    "updated_at": "2026-12-02T14:03:11.52+00:00",
    "status": "aguardando_pagamento",
    "customer": { "name": "Ana Souza", "phone": "69992695898", "email": "ana@exemplo.com", "address": "Rua X, 100", "city": "Vilhena/RO" },
    "delivery": "entrega_vilhena",
    "delivery_fee": 10,
    "items": [
      {
        "product_id": "p-caminhao-6x2",
        "name": "Miniatura do seu caminhão",
        "quantity": 1,
        "unit_price": 300,
        "customization": { "text": "Ana", "color": "Branco", "notes": "cabine vermelha", "images": ["referencias/0f8f….jpg"] }
      }
    ],
    "subtotal": 300,
    "total": 310,
    "notes": null,
    "payment_provider": null,
    "payment_id": null,
    "paid_at": null
  }
}
```

No `pedido_pago`, `type` é `"pedido_pago"` e o `order` já vem com `status: "pago"`, `payment_provider: "mercadopago"`,
`payment_id` e `paid_at`. `customer.phone` vem só com dígitos, normalmente DDD + número sem o 55 (no n8n, acrescente o `55` se faltar).
`images` são caminhos no bucket privado (não abrem no navegador): para mandar as fotos, o n8n precisa gerar URL assinada
com a service role (`POST /storage/v1/object/sign/referencias/<arquivo>`).

## Deploy

Vercel ou Netlify, com as variáveis do `.env`. O redirecionamento de SPA já está configurado.
