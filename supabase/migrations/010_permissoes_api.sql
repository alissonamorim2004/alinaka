-- Permissões da API (PostgREST) nas tabelas.
-- Rodar depois de todas as anteriores.
--
-- Projetos novos do Supabase não dão mais acesso automático da API às tabelas criadas por SQL:
-- sem estes grants, a loja não lê produtos, o painel não lê pedidos e as edge functions (service_role) falham.
-- Os grants abrem a tabela; quem decide QUAIS LINHAS cada um vê/altera continua sendo o RLS (001_init.sql).
-- Tabela nova = grant novo aqui (numa migration nova).

-- Produtos: todo mundo lê (RLS: só ativos, ou tudo para admin); escrever só admin (RLS).
grant select on table products to anon, authenticated;
grant insert, update, delete on table products to authenticated;

-- Pedidos: o site cria pela create_order (security definer); só admin lê e muda status (RLS).
grant select, update on table orders to authenticated;

-- Orçamentos B2B: qualquer um envia; só admin lê e muda status (RLS).
grant insert on table quote_requests to anon, authenticated;
grant select, update on table quote_requests to authenticated;

-- Admins: o próprio usuário consegue ver se é admin (RLS).
grant select on table admins to authenticated;

-- settings: nada para anon/authenticated (só service_role e funções security definer).
revoke all on table settings from anon, authenticated;

-- Edge functions usam a service_role (ignora RLS, mas precisa do grant na tabela).
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
