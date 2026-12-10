-- =============================================================
-- Cars Health — Schéma Supabase
-- À coller dans : Supabase Dashboard > SQL Editor > New query
-- =============================================================

-- Tables
CREATE TABLE public.vehicles (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  make             TEXT NOT NULL,
  model            TEXT NOT NULL,
  year             INTEGER NOT NULL,
  vin              TEXT,
  license_plate    TEXT NOT NULL,
  mileage          INTEGER NOT NULL DEFAULT 0,
  color            TEXT,
  fuel_type        TEXT NOT NULL DEFAULT 'gasoline',
  purchase_date    DATE,
  notes            TEXT,
  share_token      UUID DEFAULT gen_random_uuid() UNIQUE NOT NULL,
  is_share_enabled BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at       TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE TABLE public.interventions (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id           UUID REFERENCES public.vehicles(id) ON DELETE CASCADE NOT NULL,
  user_id              UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  type                 TEXT NOT NULL DEFAULT 'other',
  title                TEXT NOT NULL,
  description          TEXT,
  date                 DATE NOT NULL,
  mileage              INTEGER NOT NULL DEFAULT 0,
  cost                 NUMERIC(10,2),
  garage               TEXT,
  technician           TEXT,
  parts                JSONB,
  next_service_mileage INTEGER,
  next_service_date    DATE,
  created_at           TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE TABLE public.alerts (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id              UUID REFERENCES public.vehicles(id) ON DELETE CASCADE NOT NULL,
  user_id                 UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  trigger_type            TEXT NOT NULL DEFAULT 'mileage',
  title                   TEXT NOT NULL,
  description             TEXT,
  trigger_mileage         INTEGER,
  trigger_date            DATE,
  interval_mileage        INTEGER,
  interval_days           INTEGER,
  is_active               BOOLEAN NOT NULL DEFAULT true,
  is_dismissed            BOOLEAN NOT NULL DEFAULT false,
  last_triggered_date     DATE,
  last_triggered_mileage  INTEGER,
  created_at              TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- Photos du véhicule (tableau d'Attachment, fichiers dans le bucket intervention-attachments
-- sous {user_id}/vehicle-photos/{vehicle_id}/)
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS photos JSONB;

-- Annonce de vente (VehicleListing). Lisible via le lien de partage : aucune info privée.
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS listing JSONB;

-- Row Level Security
ALTER TABLE public.vehicles     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interventions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts       ENABLE ROW LEVEL SECURITY;

-- Vehicles : propriétaire peut tout faire
CREATE POLICY "owner_all_vehicles" ON public.vehicles
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Vehicles : lecture publique si partage activé
CREATE POLICY "public_read_shared_vehicles" ON public.vehicles
  FOR SELECT USING (is_share_enabled = true);

-- Interventions : propriétaire peut tout faire
CREATE POLICY "owner_all_interventions" ON public.interventions
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Interventions : lecture publique si le véhicule parent est partagé
CREATE POLICY "public_read_shared_interventions" ON public.interventions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.vehicles
      WHERE vehicles.id = interventions.vehicle_id
        AND vehicles.is_share_enabled = true
    )
  );

-- Alertes : propriétaire seulement (jamais publiques)
CREATE POLICY "owner_all_alerts" ON public.alerts
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ============================================================
-- STORAGE : bucket privé "intervention-attachments"
-- Chemins : <user_id>/<intervention_id>/<fichier>        (factures, PV…)
--           <user_id>/vehicle-photos/<vehicle_id>/<fichier> (photos)
-- Les factures ne sont JAMAIS lisibles publiquement : elles contiennent
-- des données personnelles. Seules les photos d'un véhicule partagé le sont.
-- ============================================================

-- Supprime les anciennes policies du bucket (dont l'accès anonyme total)
DO $$
DECLARE pol record;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%intervention-attachments%'
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', pol.policyname);
  END LOOP;
END $$;

-- Propriétaire : accès complet à son dossier
CREATE POLICY "attachments_owner_select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'intervention-attachments' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "attachments_owner_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'intervention-attachments' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "attachments_owner_update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'intervention-attachments' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "attachments_owner_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'intervention-attachments' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Public : uniquement les photos d'un véhicule dont le partage est activé
CREATE POLICY "attachments_public_shared_vehicle_photos" ON storage.objects FOR SELECT TO anon, authenticated
  USING (
    bucket_id = 'intervention-attachments'
    AND (storage.foldername(name))[2] = 'vehicle-photos'
    AND EXISTS (
      SELECT 1 FROM public.vehicles v
      WHERE v.id::text = (storage.foldername(name))[3]
        AND v.user_id::text = (storage.foldername(name))[1]
        AND v.is_share_enabled = true
    )
  );
