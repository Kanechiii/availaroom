-- DISPOSABLE ONLY: deterministic comparison of the small synthetic fixture.
\set ON_ERROR_STOP on
set timezone='UTC';
set search_path=pg_catalog;
-- Every ordinary application/auth fixture table, including private audits.
-- Never log these digests from a real database. The result stays in a temp file.
select format(
  'select jsonb_build_array(%L,count(*),md5(coalesce(string_agg(to_jsonb(t)::text,E''\n'' order by to_jsonb(t)::text collate "C"),'''')))::text from %I.%I t',
  'data:'||n.nspname||'.'||c.relname,n.nspname,c.relname)
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('auth','public','private') and c.relkind in ('r','p')
order by n.nspname,c.relname
\gexec
select format('select jsonb_build_array(%L,last_value,is_called)::text from %I.%I',
  'sequence:'||n.nspname||'.'||c.relname,n.nspname,c.relname)
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('auth','public','private') and c.relkind='S'
order by n.nspname,c.relname
\gexec
-- Compare meaningful security and schema properties by name, not cluster OID.
-- ACL entries are normalized by sorting. pg_dump may omit an explicit ACL
-- that equals PostgreSQL's built-in default. NULL is not an empty ACL: it
-- denotes the object's default privileges. Preserve all grantors, grantees,
-- privileges and grant options, including explicit nondefault ACLs.
select jsonb_build_array('schema',nspname,pg_get_userbyid(nspowner),
  array(select x::text from unnest(nspacl) x order by x::text))::text
from pg_namespace where nspname in ('auth','public','private','extensions') order by nspname;
select jsonb_build_array('relation',n.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner),
  c.relrowsecurity,c.relforcerowsecurity,
  array(select x::text from unnest(coalesce(c.relacl,
    acldefault(case when c.relkind='S' then 's'::"char" else 'r'::"char" end,c.relowner))) x order by x::text))::text
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('auth','public','private') and c.relkind in ('r','p','S','v','m')
order by n.nspname,c.relname;
select jsonb_build_array('column',n.nspname,c.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,
  pg_get_expr(d.adbin,d.adrelid),array(select x::text from unnest(a.attacl) x order by x::text))::text
from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
where n.nspname in ('auth','public','private') and c.relkind in ('r','p','v','m') and a.attnum>0 and not a.attisdropped
order by n.nspname,c.relname,a.attnum;
select jsonb_build_array('constraint',n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid),k.convalidated)::text
from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('auth','public','private') order by n.nspname,c.relname,k.conname;
select jsonb_build_array('index',schemaname,tablename,indexname,indexdef)::text
from pg_indexes where schemaname in ('auth','public','private') order by schemaname,tablename,indexname;
select jsonb_build_array('policy',schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check)::text
from pg_policies where schemaname in ('auth','public','private') order by schemaname,tablename,policyname;
select jsonb_build_array('function',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),
  pg_get_userbyid(p.proowner),p.prosecdef,p.proconfig,pg_get_functiondef(p.oid),
  array(select x::text from unnest(p.proacl) x order by x::text))::text
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('auth','public','private') and p.prokind='f'
order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid);
select jsonb_build_array('trigger',n.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid))::text
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('auth','public','private') and not t.tgisinternal order by n.nspname,c.relname,t.tgname;
select jsonb_build_array('publication',pubname,schemaname,tablename,attnames,rowfilter)::text
from pg_publication_tables order by pubname,schemaname,tablename;
select jsonb_build_array('extension',extname,extversion,nspname)::text
from pg_extension e join pg_namespace n on n.oid=e.extnamespace order by extname;
