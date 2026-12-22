CREATE TABLE service_status (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    message text NOT NULL
);

-- Declared in rank order so that max() and ORDER BY return the highest role.
CREATE TYPE project_role AS ENUM ('VIEWER', 'EDITOR', 'OWNER');
CREATE TYPE scope_type AS ENUM ('ITEM', 'COMPONENT');
CREATE TYPE identification_source AS ENUM (
    'ITEM_DEF', 'IMPACT_RATING', 'THREAT_DERIVED', 'CATALOGUE'
);
CREATE TYPE cybersecurity_property_type AS ENUM (
    'CONFIDENTIALITY', 'INTEGRITY', 'AVAILABILITY'
);
CREATE TYPE impact_category AS ENUM ('SAFETY', 'FINANCIAL', 'OPERATIONAL', 'PRIVACY');
CREATE TYPE impact_rating_value AS ENUM (
    'SEVERE', 'MAJOR', 'MODERATE', 'NEGLIGIBLE', 'OMITTED'
);
CREATE TYPE elicitation_method AS ENUM (
    'GROUP_DISCUSSION', 'MALICIOUS_USE_CASE', 'EVITA', 'TVRA', 'PASTA', 'STRIDE', 'OTHER'
);
CREATE TYPE attack_feasibility AS ENUM ('HIGH', 'MEDIUM', 'LOW', 'VERY_LOW');
CREATE TYPE analysis_approach AS ENUM ('TOP_DOWN', 'BOTTOM_UP');
CREATE TYPE risk_determination_method AS ENUM ('RISK_MATRIX', 'RISK_FORMULA');
CREATE TYPE risk_treatment_option AS ENUM ('AVOIDING', 'REDUCING', 'SHARING', 'RETAINING');
CREATE TYPE display_id_type AS ENUM (
    'ITEM', 'ASSET', 'DAMAGE_SCENARIO', 'THREAT_SCENARIO', 'ATTACK_PATH'
);

CREATE TABLE iam_user (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    external_iam_sub text NOT NULL UNIQUE,
    -- When the account sync first found the account missing in Authentik. The sync deletes the user,
    -- with their roles and favourites, once it is still missing in a later run
    -- (docs/internal/architecture/iam/project-roles.md#deleted-accounts).
    missing_since timestamptz
);

CREATE TABLE iam_group (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    external_iam_group_id text NOT NULL UNIQUE,
    -- When the account sync first found the group missing in Authentik. The sync deletes the group,
    -- with its role assignments, once it is still missing in a later run
    -- (docs/internal/architecture/iam/project-roles.md#deleted-accounts).
    missing_since timestamptz
);

CREATE TABLE project_title_image (
    id uuid PRIMARY KEY,
    content_type text NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg')),
    size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
    sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    -- An upload records its image before writing the object and clears pending when the project
    -- refers to it. Cleanup deletes unreferenced images, pending ones only after a grace period.
    pending boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tara_project (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    description text,
    archived_at timestamptz,
    default_rating_method text CHECK (default_rating_method IN ('ATTACK_POTENTIAL', 'CVSS', 'ATTACK_VECTOR')),
    title_image_id uuid UNIQUE REFERENCES project_title_image(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    -- Set when an Owner deletes the project. The project is then hidden from everyone and deleted for
    -- good after the grace period, unless an operator restores it (docs/internal/architecture/audit.md).
    deleted_at timestamptz,
    -- Every editable table has a version, which every update raises. Writes send the version they
    -- are based on (If-Match), see docs/internal/architecture/backend/backend-architecture.md.
    version integer NOT NULL DEFAULT 1
);

CREATE INDEX tara_project_deleted_at_idx ON tara_project (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE project_role_assignment (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tara_project_id uuid NOT NULL REFERENCES tara_project (id) ON DELETE CASCADE,
    user_id uuid REFERENCES iam_user (id) ON DELETE CASCADE,
    group_id uuid REFERENCES iam_group (id) ON DELETE CASCADE,
    project_role project_role NOT NULL,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    version integer NOT NULL DEFAULT 1,
    CONSTRAINT project_role_assignment_one_principal CHECK (
        (user_id IS NOT NULL) <> (group_id IS NOT NULL)
    ),
    CONSTRAINT project_role_assignment_one_user_role UNIQUE (tara_project_id, user_id),
    CONSTRAINT project_role_assignment_one_group_role UNIQUE (tara_project_id, group_id)
);

CREATE INDEX project_role_assignment_user_id_idx ON project_role_assignment (user_id);
CREATE INDEX project_role_assignment_group_id_idx ON project_role_assignment (group_id);

-- Personal favourites (#232). Deleting the user or the project deletes the favourite, never the other way round.
CREATE TABLE project_favorite (
    user_id uuid NOT NULL REFERENCES iam_user (id) ON DELETE CASCADE,
    tara_project_id uuid NOT NULL REFERENCES tara_project (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, tara_project_id)
);

CREATE INDEX project_favorite_tara_project_id_idx ON project_favorite (tara_project_id);

-- Audit history: one row per successful change, written in the transaction of the change
-- (docs/internal/architecture/audit.md). No foreign keys, so events outlive the project, assignment,
-- and user they describe. IDs only, never names or email addresses.
-- occurred_at uses clock_timestamp(), not now(): now() is the start of the transaction, so several
-- events written in one transaction would share it and lose their order.
CREATE TABLE audit_event (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    tara_project_id uuid NOT NULL,
    actor_user_id uuid NOT NULL,
    event text NOT NULL,
    target_type text NOT NULL,
    target_id uuid NOT NULL,
    before jsonb,
    after jsonb,
    request_id text
);

CREATE INDEX audit_event_project_time_idx ON audit_event (tara_project_id, occurred_at DESC);
-- Finds the project.deleted events for the retention cleanup.
CREATE INDEX audit_event_project_deleted_idx ON audit_event (occurred_at) WHERE event = 'project.deleted';

-- Display IDs (docs/internal/architecture/data-model.md#27-display-ids): the last number assigned per
-- project and element type. Create queries raise it in the same statement as the insert; it never
-- goes down, so numbers of deleted elements are not reused.
CREATE TABLE display_id_counter (
    tara_project_id uuid NOT NULL REFERENCES tara_project (id) ON DELETE CASCADE,
    element_type display_id_type NOT NULL,
    last_number integer NOT NULL CHECK (last_number > 0),
    PRIMARY KEY (tara_project_id, element_type)
);

CREATE TABLE item_definition (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tara_project_id uuid NOT NULL REFERENCES tara_project (id) ON DELETE CASCADE,
    display_number integer NOT NULL CHECK (display_number > 0),
    name text NOT NULL,
    scope_type scope_type NOT NULL,
    lifecycle_phase text,
    boundary text,
    functions text,
    operational_environment text,
    item_definition_wp_09_01 text,
    cybersecurity_specs_wp_10_01 text,
    architectural_design text,
    created_at timestamptz NOT NULL DEFAULT now(),
    version integer NOT NULL DEFAULT 1,
    -- Its index also serves lookups of a project's items.
    CONSTRAINT item_definition_display_number_key UNIQUE (tara_project_id, display_number),
    -- Target of the elements' (item_definition_id, tara_project_id) foreign keys.
    CONSTRAINT item_definition_id_project_key UNIQUE (id, tara_project_id)
);

-- Elements of an item (asset, damage_scenario, threat_scenario, attack_path) repeat the item's
-- project, so that their display numbers are unique per project; the foreign key keeps it consistent.
CREATE TABLE asset (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    item_definition_id uuid NOT NULL,
    tara_project_id uuid NOT NULL,
    display_number integer NOT NULL CHECK (display_number > 0),
    name text NOT NULL,
    description text,
    identification_source identification_source,
    version integer NOT NULL DEFAULT 1,
    CONSTRAINT asset_item_definition_fk FOREIGN KEY (item_definition_id, tara_project_id)
        REFERENCES item_definition (id, tara_project_id) ON DELETE CASCADE,
    CONSTRAINT asset_display_number_key UNIQUE (tara_project_id, display_number),
    -- Target of the attachments' (asset_id, project_id) foreign key.
    CONSTRAINT asset_id_project_key UNIQUE (id, tara_project_id)
);

CREATE INDEX asset_item_definition_id_idx ON asset (item_definition_id);

CREATE TABLE asset_cybersecurity_property (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id uuid NOT NULL REFERENCES asset (id) ON DELETE CASCADE,
    property_type cybersecurity_property_type NOT NULL,
    description text,
    version integer NOT NULL DEFAULT 1,
    UNIQUE (asset_id, property_type)
);

CREATE TABLE damage_scenario (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    item_definition_id uuid NOT NULL,
    tara_project_id uuid NOT NULL,
    display_number integer NOT NULL CHECK (display_number > 0),
    title text NOT NULL,
    functionality_adverse_relation text,
    road_user_harm_description text,
    version integer NOT NULL DEFAULT 1,
    CONSTRAINT damage_scenario_item_definition_fk FOREIGN KEY (item_definition_id, tara_project_id)
        REFERENCES item_definition (id, tara_project_id) ON DELETE CASCADE,
    CONSTRAINT damage_scenario_display_number_key UNIQUE (tara_project_id, display_number),
    -- Target of the attachments' (damage_scenario_id, project_id) foreign key.
    CONSTRAINT damage_scenario_id_project_key UNIQUE (id, tara_project_id)
);

CREATE INDEX damage_scenario_item_definition_id_idx ON damage_scenario (item_definition_id);

CREATE TABLE damage_scenario_asset_property (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    damage_scenario_id uuid NOT NULL REFERENCES damage_scenario (id) ON DELETE CASCADE,
    asset_cybersecurity_property_id uuid NOT NULL REFERENCES asset_cybersecurity_property (id) ON DELETE CASCADE,
    compromise_mechanism_note text,
    version integer NOT NULL DEFAULT 1,
    UNIQUE (damage_scenario_id, asset_cybersecurity_property_id)
);

CREATE INDEX damage_scenario_asset_property_property_id_idx
    ON damage_scenario_asset_property (asset_cybersecurity_property_id);

CREATE TABLE impact_rating (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    damage_scenario_id uuid NOT NULL REFERENCES damage_scenario (id) ON DELETE CASCADE,
    impact_category impact_category NOT NULL,
    rating_value impact_rating_value,
    is_omitted_by_pm_15_07 boolean NOT NULL DEFAULT false,
    omission_or_rating_rationale text,
    reused_from_functional_safety boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1,
    UNIQUE (damage_scenario_id, impact_category),
    CONSTRAINT impact_rating_omission_consistent CHECK (
        is_omitted_by_pm_15_07 = (rating_value IS NOT NULL AND rating_value = 'OMITTED')
    ),
    CONSTRAINT impact_rating_functional_safety_category CHECK (
        NOT reused_from_functional_safety OR impact_category = 'SAFETY'
    )
);

CREATE TABLE threat_scenario (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    item_definition_id uuid NOT NULL,
    tara_project_id uuid NOT NULL,
    display_number integer NOT NULL CHECK (display_number > 0),
    title text NOT NULL,
    cause_of_compromise text,
    elicitation_method elicitation_method,
    technical_notes text,
    -- The aggregated attack feasibility and the highest risk value are calculated when read
    -- (docs/internal/dev-workflow/risk-api.md), so rating changes do not raise the version.
    version integer NOT NULL DEFAULT 1,
    CONSTRAINT threat_scenario_item_definition_fk FOREIGN KEY (item_definition_id, tara_project_id)
        REFERENCES item_definition (id, tara_project_id) ON DELETE CASCADE,
    CONSTRAINT threat_scenario_display_number_key UNIQUE (tara_project_id, display_number),
    -- Target of the attachments' (threat_scenario_id, project_id) foreign key.
    CONSTRAINT threat_scenario_id_project_key UNIQUE (id, tara_project_id)
);

CREATE INDEX threat_scenario_item_definition_id_idx ON threat_scenario (item_definition_id);

CREATE TABLE threat_scenario_asset_property (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    threat_scenario_id uuid NOT NULL REFERENCES threat_scenario (id) ON DELETE CASCADE,
    asset_cybersecurity_property_id uuid NOT NULL REFERENCES asset_cybersecurity_property (id) ON DELETE CASCADE,
    version integer NOT NULL DEFAULT 1,
    UNIQUE (threat_scenario_id, asset_cybersecurity_property_id)
);

CREATE INDEX threat_scenario_asset_property_property_id_idx
    ON threat_scenario_asset_property (asset_cybersecurity_property_id);

CREATE TABLE threat_damage_link (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    threat_scenario_id uuid NOT NULL REFERENCES threat_scenario (id) ON DELETE CASCADE,
    damage_scenario_id uuid NOT NULL REFERENCES damage_scenario (id) ON DELETE CASCADE,
    UNIQUE (threat_scenario_id, damage_scenario_id)
);

CREATE INDEX threat_damage_link_damage_scenario_id_idx ON threat_damage_link (damage_scenario_id);

CREATE TABLE attack_path (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    item_definition_id uuid NOT NULL,
    tara_project_id uuid NOT NULL,
    display_number integer NOT NULL CHECK (display_number > 0),
    title text NOT NULL,
    analysis_approach analysis_approach,
    is_partial_early_stage boolean NOT NULL DEFAULT true,
    attack_steps_and_weaknesses jsonb,
    initial_rating_method text NOT NULL DEFAULT 'ATTACK_POTENTIAL' CHECK (initial_rating_method IN ('ATTACK_POTENTIAL', 'CVSS', 'ATTACK_VECTOR')),
    version integer NOT NULL DEFAULT 1,
    CONSTRAINT attack_path_item_definition_fk FOREIGN KEY (item_definition_id, tara_project_id)
        REFERENCES item_definition (id, tara_project_id) ON DELETE CASCADE,
    CONSTRAINT attack_path_display_number_key UNIQUE (tara_project_id, display_number),
    -- Target of the attachments' (attack_path_id, project_id) foreign key.
    CONSTRAINT attack_path_id_project_key UNIQUE (id, tara_project_id)
);

CREATE INDEX attack_path_item_definition_id_idx ON attack_path (item_definition_id);

CREATE TABLE threat_attack_path_link (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    threat_scenario_id uuid NOT NULL REFERENCES threat_scenario (id) ON DELETE CASCADE,
    attack_path_id uuid NOT NULL REFERENCES attack_path (id) ON DELETE CASCADE,
    UNIQUE (threat_scenario_id, attack_path_id)
);

CREATE INDEX threat_attack_path_link_attack_path_id_idx ON threat_attack_path_link (attack_path_id);

CREATE TABLE attack_feasibility_rating (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    attack_path_id uuid NOT NULL UNIQUE REFERENCES attack_path (id) ON DELETE CASCADE,
    rating_method text NOT NULL DEFAULT 'ATTACK_POTENTIAL' CHECK (rating_method IN ('ATTACK_POTENTIAL', 'CVSS', 'ATTACK_VECTOR')),
    cvss_attack_vector text CHECK (cvss_attack_vector IN ('NETWORK', 'ADJACENT', 'LOCAL', 'PHYSICAL')),
    cvss_attack_complexity text CHECK (cvss_attack_complexity IN ('LOW', 'HIGH')),
    cvss_privileges_required text CHECK (cvss_privileges_required IN ('NONE', 'LOW', 'HIGH')),
    cvss_user_interaction text CHECK (cvss_user_interaction IN ('NONE', 'REQUIRED')),
    cvss_scope text CHECK (cvss_scope IN ('UNCHANGED', 'CHANGED')),
    attack_vector text CHECK (attack_vector IN ('NETWORK', 'ADJACENT', 'LOCAL', 'PHYSICAL')),
    ap_elapsed_time integer CHECK (ap_elapsed_time >= 0),
    ap_specialist_expertise integer CHECK (ap_specialist_expertise >= 0),
    ap_knowledge_of_item integer CHECK (ap_knowledge_of_item >= 0),
    ap_window_of_opportunity integer CHECK (ap_window_of_opportunity >= 0),
    ap_equipment integer CHECK (ap_equipment >= 0),
    ap_total_score integer CHECK (ap_total_score >= 0),
    feasibility_rating attack_feasibility,
    rationale text,
    -- Only the selected method may have inputs. CVSS needs all five metrics;
    -- attack vector needs its vector. Attack potential keeps supporting partial drafts.
    -- num_nonnulls counts populated fields, including numeric values of zero.
    CONSTRAINT attack_feasibility_method_inputs CHECK (
        (rating_method = 'ATTACK_POTENTIAL'
            AND num_nonnulls(cvss_attack_vector, cvss_attack_complexity, cvss_privileges_required, cvss_user_interaction, cvss_scope, attack_vector) = 0)
        OR (rating_method = 'CVSS'
            AND num_nonnulls(cvss_attack_vector, cvss_attack_complexity, cvss_privileges_required, cvss_user_interaction, cvss_scope) = 5
            AND num_nonnulls(ap_elapsed_time, ap_specialist_expertise, ap_knowledge_of_item, ap_window_of_opportunity, ap_equipment, ap_total_score, attack_vector) = 0)
        OR (rating_method = 'ATTACK_VECTOR' AND attack_vector IS NOT NULL
            AND num_nonnulls(ap_elapsed_time, ap_specialist_expertise, ap_knowledge_of_item, ap_window_of_opportunity, ap_equipment, ap_total_score,
                cvss_attack_vector, cvss_attack_complexity, cvss_privileges_required, cvss_user_interaction, cvss_scope) = 0)
    ),
    version integer NOT NULL DEFAULT 1,
    CONSTRAINT attack_feasibility_rating_total_consistent CHECK (
        ap_total_score IS NULL OR (
            ap_elapsed_time IS NOT NULL
            AND ap_specialist_expertise IS NOT NULL
            AND ap_knowledge_of_item IS NOT NULL
            AND ap_window_of_opportunity IS NOT NULL
            AND ap_equipment IS NOT NULL
            AND ap_total_score = ap_elapsed_time + ap_specialist_expertise
                + ap_knowledge_of_item + ap_window_of_opportunity + ap_equipment
        )
    )
);

CREATE TABLE risk_value (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    threat_scenario_id uuid NOT NULL REFERENCES threat_scenario (id) ON DELETE CASCADE,
    impact_rating_id uuid NOT NULL REFERENCES impact_rating (id) ON DELETE CASCADE,
    risk_score integer NOT NULL CHECK (risk_score BETWEEN 1 AND 5),
    determination_method risk_determination_method NOT NULL,
    version integer NOT NULL DEFAULT 1,
    UNIQUE (threat_scenario_id, impact_rating_id),
    UNIQUE (id, threat_scenario_id)
);

CREATE INDEX risk_value_impact_rating_id_idx ON risk_value (impact_rating_id);

CREATE TABLE risk_treatment_decision (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    threat_scenario_id uuid NOT NULL REFERENCES threat_scenario (id) ON DELETE CASCADE,
    risk_value_id uuid,
    treatment_option risk_treatment_option NOT NULL,
    decision_rationale text,
    is_cybersecurity_claim boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1,
    -- The backend releases a decision's reference itself before it removes a risk value (Store.RecalculateRisks,
    -- Store.ReleaseRiskValues); this only covers direct SQL deletes. The column list must stay: Atlas drops it when it
    -- generates the constraint, which would also clear the NOT NULL threat_scenario_id (see
    -- migrations/20261130203004_calculated_risks.sql, written by hand).
    CONSTRAINT risk_treatment_decision_risk_threat_fk
        FOREIGN KEY (risk_value_id, threat_scenario_id)
        REFERENCES risk_value (id, threat_scenario_id) ON DELETE SET NULL (risk_value_id),
    CONSTRAINT risk_treatment_decision_claim_required CHECK (
        treatment_option NOT IN ('RETAINING', 'SHARING') OR is_cybersecurity_claim
    )
);

CREATE INDEX risk_treatment_decision_threat_scenario_id_idx
    ON risk_treatment_decision (threat_scenario_id);
CREATE INDEX risk_treatment_decision_risk_value_id_idx
    ON risk_treatment_decision (risk_value_id, threat_scenario_id);

CREATE TABLE attachment (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid REFERENCES tara_project (id) ON DELETE SET NULL,
    item_definition_id uuid,
    file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
    content_type text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
    sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    s3_object_key uuid NOT NULL UNIQUE,
    -- NULL once the account sync has deleted the uploader; the file stays with its project.
    uploaded_by uuid REFERENCES iam_user (id) ON DELETE SET NULL,
    delete_pending boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    asset_id uuid,
    damage_scenario_id uuid,
    threat_scenario_id uuid,
    attack_path_id uuid,
    -- The element the attachment belongs to; NULL for a project attachment.
    parent_id uuid GENERATED ALWAYS AS (
        COALESCE(item_definition_id, asset_id, damage_scenario_id, threat_scenario_id, attack_path_id)
    ) STORED,
    CONSTRAINT attachment_one_parent CHECK (
        num_nonnulls(item_definition_id, asset_id, damage_scenario_id, threat_scenario_id, attack_path_id) <= 1
    ),
    -- Deleting the element also clears project_id, which queues the file for the cleanup worker
    -- and keeps the object key so that it can retry.
    CONSTRAINT attachment_item_definition_fkey FOREIGN KEY (item_definition_id, project_id)
        REFERENCES item_definition (id, tara_project_id) ON DELETE SET NULL,
    CONSTRAINT attachment_asset_fkey FOREIGN KEY (asset_id, project_id)
        REFERENCES asset (id, tara_project_id) ON DELETE SET NULL,
    CONSTRAINT attachment_damage_scenario_fkey FOREIGN KEY (damage_scenario_id, project_id)
        REFERENCES damage_scenario (id, tara_project_id) ON DELETE SET NULL,
    CONSTRAINT attachment_threat_scenario_fkey FOREIGN KEY (threat_scenario_id, project_id)
        REFERENCES threat_scenario (id, tara_project_id) ON DELETE SET NULL,
    CONSTRAINT attachment_attack_path_fkey FOREIGN KEY (attack_path_id, project_id)
        REFERENCES attack_path (id, tara_project_id) ON DELETE SET NULL
);
CREATE INDEX attachment_project_id_created_at_id_idx ON attachment (project_id, created_at, id);
CREATE INDEX attachment_parent_id_idx ON attachment (project_id, parent_id, created_at, id)
    WHERE parent_id IS NOT NULL;
CREATE INDEX attachment_pending_deletion_idx ON attachment (id) WHERE delete_pending OR project_id IS NULL;
