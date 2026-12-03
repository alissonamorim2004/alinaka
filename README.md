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
2. No **SQL Editor**, rode `supabase/migrations/001_init.sql`, depois `002_seed_products.sql` e `003_storage_produtos.sql`
   (cria o bucket `produtos` para fotos e modelos 3D).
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

## Pagamento

No MVP, o cliente finaliza o pedido e envia o resumo pronto no WhatsApp para combinar Pix ou cartão.
As edge functions do Asaas (Pix automático + webhook) já estão em `supabase/functions/`. Ver `CLAUDE.md`, item 4.

## Deploy

Vercel ou Netlify, com as variáveis do `.env`. O redirecionamento de SPA já está configurado.
