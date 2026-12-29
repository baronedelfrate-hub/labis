-- Campos extras do atendimento (tela Consulta, como no XLAB). Todos opcionais: nada muda para os pedidos existentes.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS solicitation_number text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS attendance_number text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS weight_kg numeric(6,2);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS height_cm numeric(5,1);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS last_menstruation date;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS room text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS bed text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS plan_type text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS insurance_number text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS insurance_guide text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS insurance_password text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS insurance_password_valid date;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS insurance_card_valid date;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS insurance_holder text;
-- Cartão Nacional de Saúde (cartão SUS) do paciente
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS cns text;
