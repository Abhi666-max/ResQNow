-- 0018_grant_execute_get_my_role.sql
-- Ensures authenticated users can execute public.get_my_role() for role verification
-- while keeping EXECUTE revoked from PUBLIC and anon.

REVOKE ALL ON FUNCTION public.get_my_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;
