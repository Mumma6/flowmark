DROP TABLE "evidence_captures";--> statement-breakpoint
DROP TABLE "project_evidence_publications";--> statement-breakpoint
DROP TABLE "saved_investigations";--> statement-breakpoint
DROP TABLE "shared_investigations";--> statement-breakpoint
ALTER TABLE "project_invitations" DROP CONSTRAINT "project_invitation_role_check";--> statement-breakpoint
ALTER TABLE "project_members" DROP CONSTRAINT "project_members_role_check";--> statement-breakpoint
-- Retire business-only access; never promote it into diagnostic access.
DELETE FROM agent_access_grant_projects g USING oauth_refresh_token r, project_members m
WHERE g.authorization_code_id=r.authorization_code_id AND r.user_id=m.user_id AND g.project_id=m.project_id AND m.role='business';--> statement-breakpoint
DELETE FROM project_invitations WHERE role='business';--> statement-breakpoint
DELETE FROM project_members WHERE role='business';--> statement-breakpoint
-- Rebase persisted cleanup phases after removing the obsolete metadata batch.
UPDATE data_lifecycle_operations SET phase=phase-1 WHERE state='purging' AND scope->>'kind'='project' AND phase>=7;--> statement-breakpoint
UPDATE account_lifecycle_operations SET phase=phase-1 WHERE state='purging' AND phase>=13;--> statement-breakpoint
ALTER TABLE "project_invitations" ADD CONSTRAINT "project_invitation_role_check" CHECK ("project_invitations"."role" IN ('viewer'));--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_role_check" CHECK ("project_members"."role" IN ('owner', 'viewer'));
--> statement-breakpoint
DROP FUNCTION flowmark_reject_shared_investigation_update();--> statement-breakpoint
DROP FUNCTION flowmark_guard_evidence_capture();--> statement-breakpoint
CREATE OR REPLACE FUNCTION flowmark_guard_project_lifecycle() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  row_data jsonb;
  target_project uuid;
  project_state projects%ROWTYPE;
  cleanup text;
  owner_state record;
BEGIN
  IF TG_OP = 'DELETE' THEN row_data := to_jsonb(OLD); ELSE row_data := to_jsonb(NEW); END IF;
  IF TG_TABLE_NAME = 'projects' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM 1 FROM workspaces WHERE id = NEW.workspace_id FOR KEY SHARE;
      RETURN NEW;
    END IF;
    target_project := OLD.id;
  ELSIF TG_TABLE_NAME = 'workflows' OR row_data ? 'project_id' THEN
    target_project := (row_data ->> 'project_id')::uuid;
  ELSIF TG_TABLE_NAME = 'workflow_runs' THEN
    SELECT project_id INTO target_project FROM workflows WHERE id = (row_data ->> 'workflow_id')::uuid;
  ELSE
    SELECT w.project_id INTO target_project FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id WHERE r.id = (row_data ->> 'run_id')::uuid;
  END IF;
  cleanup := current_setting('flowmark.cleanup_operation', true);
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'agent_access_grant_projects' THEN
    -- Revoking a deleting user's own grant/client must not depend on the other
    -- project's independent cleanup finishing first. Never admit new bindings.
    PERFORM 1 FROM oauth_refresh_token r
      LEFT JOIN oauth_client c ON c.client_id = r.client_id
      JOIN "user" u ON u.id = r.user_id OR u.id = c.user_id
      WHERE r.authorization_code_id = OLD.authorization_code_id
        AND u.lifecycle_operation_id::text = cleanup FOR SHARE OF u;
    IF FOUND THEN RETURN OLD; END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'workflow_definition_imports' THEN
    IF NEW.actor_id IS NULL AND OLD.actor_id IS NOT NULL
      AND (to_jsonb(NEW) - 'actor_id') = (to_jsonb(OLD) - 'actor_id') THEN
      -- Account erasure may anonymize only its actor reference, even while the
      -- independently owned project is itself fenced. No metadata can change.
      PERFORM 1 FROM "user" WHERE id = OLD.actor_id
        AND lifecycle_operation_id::text = cleanup FOR SHARE;
      IF FOUND THEN RETURN NEW; END IF;
    END IF;
  END IF;
  SELECT * INTO project_state FROM projects WHERE id = target_project;
  IF NOT FOUND THEN
    -- FK cascades run after their owning project row is gone. Its final delete
    -- already held and authorized the project/account fence.
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Project unavailable' USING ERRCODE = '23514';
  END IF;
  FOR owner_state IN
    SELECT u.lifecycle_operation_id FROM "user" u
    WHERE u.id IN (SELECT m.user_id FROM project_members m WHERE m.project_id = target_project AND m.role = 'owner'
      UNION SELECT row_data->>'user_id' WHERE TG_TABLE_NAME = 'project_members' AND (TG_OP <> 'DELETE' OR row_data->>'role' = 'owner'))
    ORDER BY u.id FOR SHARE
  LOOP
    IF owner_state.lifecycle_operation_id IS NOT NULL
      AND cleanup IS DISTINCT FROM owner_state.lifecycle_operation_id::text
      AND (project_state.lifecycle_operation_id IS NULL OR cleanup IS DISTINCT FROM project_state.lifecycle_operation_id::text) THEN
      RAISE EXCEPTION 'Account cleanup in progress' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  SELECT * INTO project_state FROM projects WHERE id = target_project FOR SHARE;
  IF NOT FOUND THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Project unavailable' USING ERRCODE = '23514';
  END IF;
  cleanup := current_setting('flowmark.cleanup_operation', true);
  IF project_state.lifecycle_operation_id IS NOT NULL AND (project_state.lifecycle_operation_id IS NULL OR cleanup IS DISTINCT FROM project_state.lifecycle_operation_id::text) THEN
    RAISE EXCEPTION 'Project cleanup in progress' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME IN ('project_api_keys', 'project_browser_keys') THEN
    NEW.credential_epoch := project_state.credential_epoch;
  END IF;
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'workflow_runs' THEN
    -- now() is transaction start, which can precede a wait at the project fence.
    -- Preserve explicit historical fixture timestamps; application defaults use receipt time.
    IF NEW.created_at = transaction_timestamp() THEN NEW.created_at := clock_timestamp(); END IF;
  END IF;
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'workflow_runs' AND (row_data ->> 'started_at')::timestamptz <= project_state.new_run_after THEN
    RAISE EXCEPTION 'Run start precedes the erasure boundary' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
