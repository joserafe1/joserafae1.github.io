begin;
alter table public.perfiles add column simulacion_pagos boolean not null default false;
alter table public.pedidos_cliente
  add column metodo_pago text,
  add column estado_pedido text,
  add constraint pedidos_cliente_pago_simulado_valido check ((
    (metodo_pago is null and estado_pedido is null)
    or (metodo_pago = 'tarjeta' and estado_pedido = 'completado')
    or (metodo_pago in ('efectivo','contra_entrega')
      and estado_pedido in ('pendiente','en_preparacion','completado','cancelado'))
  ) is true);

create function public.crear_pedido_con_pago(solicitud uuid,lineas jsonb,direccion jsonb,forma text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  pedido_id uuid;
  metodo_anterior text;
begin
  if not public.correo_verificado() or not exists (
    select 1 from public.perfiles where id = auth.uid() and rol = 'cliente' and simulacion_pagos
  ) then
    raise exception 'La simulación no está habilitada para esta cuenta';
  end if;
  if solicitud is null or forma is null or forma not in ('tarjeta','efectivo','contra_entrega') then
    raise exception 'Método de pago inválido';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(solicitud::text,0));
  select metodo_pago into metodo_anterior from public.pedidos_cliente
    where id = solicitud and usuario_id = auth.uid();
  if found then
    if metodo_anterior is distinct from forma then raise exception 'La solicitud ya tiene otro método'; end if;
    return solicitud;
  end if;
  pedido_id := public.crear_pedido(solicitud,lineas,direccion);
  update public.pedidos_cliente set metodo_pago = forma,
    estado_pedido = case when forma = 'tarjeta' then 'completado' else 'pendiente' end
    where id = pedido_id and usuario_id = auth.uid();
  return pedido_id;
end;
$$;

create function public.actualizar_estado_pedido_simulado(pedido uuid,estado_actual text,nuevo_estado text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.es_admin() then raise exception 'Acceso restringido a administración'; end if;
  if nuevo_estado is null or nuevo_estado not in ('pendiente','en_preparacion','completado','cancelado') then
    raise exception 'Estado de pedido inválido';
  end if;
  update public.pedidos_cliente set estado_pedido = nuevo_estado
  where id = pedido and metodo_pago in ('efectivo','contra_entrega') and estado_pedido in (estado_actual,nuevo_estado);
  if not found then raise exception 'El pedido cambió o no admite edición manual'; end if;
end;
$$;

revoke all on function public.crear_pedido_con_pago(uuid,jsonb,jsonb,text) from public, anon;
revoke all on function public.actualizar_estado_pedido_simulado(uuid,text,text) from public, anon;
grant execute on function public.crear_pedido_con_pago(uuid,jsonb,jsonb,text) to authenticated;
grant execute on function public.actualizar_estado_pedido_simulado(uuid,text,text) to authenticated;
commit;
