CREATE TABLE public.login_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  email text,
  ip_address text,
  user_agent text,
  latitude double precision,
  longitude double precision,
  accuracy double precision,
  location_granted boolean NOT NULL DEFAULT false,
  location_error text,
  city text,
  region text,
  country text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX idx_login_logs_user_created ON public.login_logs (user_id, created_at DESC);

ALTER TABLE public.login_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own login logs"
  ON public.login_logs FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own login logs"
  ON public.login_logs FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can view all login logs"
  ON public.login_logs FOR SELECT
  USING (has_role(auth.uid(), 'admin'));
