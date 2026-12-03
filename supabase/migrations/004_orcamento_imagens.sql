-- Imagens no pedido de orçamento B2B (/empresas): logo, foto de referência, rascunho.
-- Rodar depois de 001_init.sql.
--
-- Bucket "orcamentos": visitantes podem ENVIAR (até 5 MB, só imagem), mas não listar nem apagar.
-- É público para o link funcionar no WhatsApp; os nomes são aleatórios (UUID), então ninguém adivinha o arquivo de outro cliente.

alter table quote_requests add column if not exists images jsonb; -- ["https://.../orcamentos/uuid.png", ...]

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('orcamentos', 'orcamentos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists orcamentos_public_insert on storage.objects;
create policy orcamentos_public_insert on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'orcamentos');

drop policy if exists orcamentos_admin_delete on storage.objects;
create policy orcamentos_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'orcamentos' and public.is_admin());
