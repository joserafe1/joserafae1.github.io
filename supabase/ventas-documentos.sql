-- Aplicar al proyecto NO NAME después de schema.sql.
begin;

alter table public.pedidos_cliente add column if not exists emisor_factura jsonb;

create or replace function public.capturar_emisor_factura() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select jsonb_build_object('nombre', datos->'company'->>'name', 'documento', datos->'company'->>'info0')
  into new.emisor_factura from public.administracion where id = 1;
  return new;
end;
$$;
revoke all on function public.capturar_emisor_factura() from public;
drop trigger if exists emisor_factura_al_crear on public.pedidos_cliente;
create trigger emisor_factura_al_crear before insert on public.pedidos_cliente
for each row execute function public.capturar_emisor_factura();

create table if not exists public.pagos_tienda (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos_cliente(id) on delete cascade,
  fecha timestamptz not null default now(),
  monto numeric(12,2) not null check (monto > 0),
  metodo text not null check (metodo in ('Efectivo','Tarjeta','Transferencia')),
  referencia text not null default '' check (length(referencia) <= 120),
  saldo numeric(12,2) not null check (saldo >= 0)
);
create index if not exists pagos_tienda_pedido on public.pagos_tienda(pedido_id);
alter table public.pagos_tienda enable row level security;
revoke all on public.pagos_tienda from anon, authenticated;
grant select on public.pagos_tienda to authenticated;
drop policy if exists leer_pagos_tienda on public.pagos_tienda;
create policy leer_pagos_tienda on public.pagos_tienda for select to authenticated
using (exists (select 1 from public.pedidos_cliente p
  where p.id = pedido_id and ((p.usuario_id = auth.uid() and public.correo_verificado()) or public.es_admin())));

create or replace function public.registrar_pago_tienda(solicitud uuid, pedido uuid, importe numeric, forma text, referencia_pago text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  total_pedido numeric;
  saldo_anterior numeric;
begin
  if not public.es_admin() then raise exception 'Acceso exclusivo de administración'; end if;
  if solicitud is null or importe is null or importe <= 0 or importe <> round(importe, 2)
    or forma is null or forma not in ('Efectivo','Tarjeta','Transferencia')
    or length(coalesce(referencia_pago,'')) > 120 then
    raise exception 'Datos de pago inválidos';
  end if;
  select total into total_pedido from public.pedidos_cliente where id = pedido for update;
  if not found then raise exception 'Pedido inexistente'; end if;
  if exists(select 1 from public.pagos_tienda where id = solicitud and pedido_id = pedido) then return solicitud; end if;
  select total_pedido - coalesce(sum(monto),0) into saldo_anterior from public.pagos_tienda where pedido_id = pedido;
  if importe > saldo_anterior then raise exception 'El importe supera el saldo pendiente'; end if;
  insert into public.pagos_tienda(id,pedido_id,monto,metodo,referencia,saldo)
  values(solicitud,pedido,importe,forma,coalesce(referencia_pago,''),saldo_anterior-importe);
  return solicitud;
end;
$$;
revoke all on function public.registrar_pago_tienda(uuid,uuid,numeric,text,text) from public, anon;
grant execute on function public.registrar_pago_tienda(uuid,uuid,numeric,text,text) to authenticated;

create or replace function public.directorio_clientes_tienda()
returns table(id uuid, email text, activo boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_admin() then raise exception 'Acceso exclusivo de administración'; end if;
  return query select u.id, u.email::text,
    (u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until <= now()))
  from public.perfiles p join auth.users u on u.id = p.id where p.rol = 'cliente';
end;
$$;
revoke all on function public.directorio_clientes_tienda() from public, anon;
grant execute on function public.directorio_clientes_tienda() to authenticated;

notify pgrst, 'reload schema';
commit;
