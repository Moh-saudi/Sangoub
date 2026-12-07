CREATE TABLE public.delivery_service_coverage (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  config jsonb NOT NULL CHECK (COALESCE(
    jsonb_typeof(config->'zones') = 'array'
    AND jsonb_typeof(config->'strictMode') = 'boolean'
    AND jsonb_typeof(config->'outsideMessage') = 'string',
    false
  )),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.delivery_service_coverage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivery_service_coverage FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.delivery_service_coverage TO anon, authenticated;
GRANT SELECT, UPDATE (config) ON public.delivery_service_coverage TO service_role;

CREATE POLICY "Public delivery coverage read" ON public.delivery_service_coverage
FOR SELECT TO anon, authenticated USING (true);

CREATE OR REPLACE FUNCTION public.touch_delivery_service_coverage()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at := greatest(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.touch_delivery_service_coverage() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER delivery_service_coverage_updated
BEFORE UPDATE OF config ON public.delivery_service_coverage
FOR EACH ROW EXECUTE FUNCTION public.touch_delivery_service_coverage();

-- Keep a previously saved map configuration, or seed the coverage currently published on the storefront.
INSERT INTO public.delivery_service_coverage (id, config)
VALUES (true, COALESCE(
  (SELECT content->'serviceZones' FROM public.app_content
   WHERE id = true
     AND jsonb_typeof(content->'serviceZones'->'zones') = 'array'
     AND jsonb_typeof(content->'serviceZones'->'strictMode') = 'boolean'
     AND jsonb_typeof(content->'serviceZones'->'outsideMessage') = 'string'),
  $coverage${
  "strictMode": true,
  "outsideMessage": "خارج النطاق",
  "zones": [
    {"id":"gov-district","name":"الحي الحكومي (العاصمة الإدارية)","city":"العاصمة الإدارية الجديدة","type":"circle","center":[30.0175,31.7375],"radiusMeters":2800,"active":true,"color":"#FF5900"},
    {"id":"r1-district","name":"الحي السكني الأول (R1)","city":"العاصمة الإدارية الجديدة","type":"circle","center":[30.0305,31.682],"radiusMeters":2200,"active":true,"color":"#2563EB"},
    {"id":"r2-district","name":"الحي السكني الثاني (R2)","city":"العاصمة الإدارية الجديدة","type":"circle","center":[30.0365,31.701],"radiusMeters":2200,"active":true,"color":"#2563EB"},
    {"id":"r3-district","name":"الحي السكني الثالث (R3 - المقصد)","city":"العاصمة الإدارية الجديدة","type":"circle","center":[30.025,31.716],"radiusMeters":2400,"active":true,"color":"#2563EB"},
    {"id":"r4-district","name":"الحي السكني الرابع (R4)","city":"العاصمة الإدارية الجديدة","type":"circle","center":[30.0445,31.718],"radiusMeters":2000,"active":true,"color":"#2563EB"},
    {"id":"r5-district","name":"الحي السكني الخامس (R5 - جاردن سيتي)","city":"العاصمة الإدارية الجديدة","type":"circle","center":[30.0055,31.695],"radiusMeters":2400,"active":true,"color":"#2563EB"},
    {"id":"r6-district","name":"الحي السكني السادس (R6)","city":"العاصمة الإدارية الجديدة","type":"circle","center":[30.002,31.718],"radiusMeters":2000,"active":true,"color":"#2563EB"},
    {"id":"r7-district","name":"الحي السكني السابع (R7)","city":"العاصمة الإدارية الجديدة","type":"circle","center":[29.992,31.745],"radiusMeters":2600,"active":true,"color":"#2563EB"},
    {"id":"r8-district","name":"الحي السكني الثامن (R8)","city":"العاصمة الإدارية الجديدة","type":"circle","center":[29.978,31.758],"radiusMeters":2600,"active":true,"color":"#2563EB"},
    {"id":"zahret-el-assema","name":"زهرة العاصمة","city":"زهرة العاصمة","type":"circle","center":[30.1235,31.732],"radiusMeters":2200,"active":true,"color":"#10B981"},
    {"id":"badr-city","name":"مدينة بدر","city":"مدينة بدر","type":"circle","center":[30.136,31.715],"radiusMeters":4200,"active":true,"color":"#8B5CF6"},
    {"id":"capital-gardens","name":"حدائق العاصمة","city":"حدائق العاصمة","type":"circle","center":[30.118,31.775],"radiusMeters":3500,"active":true,"color":"#0D9488"}
  ]
}$coverage$::jsonb
));
