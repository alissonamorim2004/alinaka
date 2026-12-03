-- Bucket público "produtos" para fotos e modelos 3D enviados pelo /painel.
-- Qualquer pessoa pode ver (a loja precisa mostrar), só admin pode enviar, trocar ou apagar.
-- Rodar depois de 001_init.sql (usa public.is_admin()).

do $$
begin
  if to_regprocedure('public.is_admin()') is null then
    raise exception 'Rode primeiro o 001_init.sql (ele cria a tabela admins e a função is_admin), depois o 002 e só então este 003.';
  end if;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'produtos',
  'produtos',
  true,
  20971520, -- 20 MB por arquivo (fotos já chegam reduzidas; modelos já chegam simplificados)
  array['image/jpeg', 'image/png', 'image/webp', 'model/gltf-binary']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists produtos_admin_insert on storage.objects;
create policy produtos_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'produtos' and public.is_admin());

drop policy if exists produtos_admin_update on storage.objects;
create policy produtos_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'produtos' and public.is_admin());

drop policy if exists produtos_admin_delete on storage.objects;
create policy produtos_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'produtos' and public.is_admin());
