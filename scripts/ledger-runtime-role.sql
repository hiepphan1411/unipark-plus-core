
DO $$ BEGIN
  CREATE ROLE unipark_runtime LOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER ROLE unipark_runtime PASSWORD :runtime_password;

DO $$ BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO unipark_runtime', current_database());
END $$;
GRANT USAGE ON SCHEMA public TO unipark_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO unipark_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO unipark_runtime;

REVOKE ALL ON TABLE reputation_events FROM unipark_runtime;
GRANT SELECT, INSERT ON TABLE reputation_events TO unipark_runtime;

\if :{?owner_role}
\else
  \set owner_role :USER
\endif
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_role" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO unipark_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_role" IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO unipark_runtime;

SELECT privilege_type
  FROM information_schema.role_table_grants
 WHERE grantee = 'unipark_runtime' AND table_name = 'reputation_events'
 ORDER BY 1;
