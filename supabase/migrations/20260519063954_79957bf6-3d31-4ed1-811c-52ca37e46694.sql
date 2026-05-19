
UPDATE storage.buckets SET public = false WHERE id = 'shared-fund-trails';

DROP POLICY IF EXISTS "Public can read shared fund trails" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can read shared-fund-trails" ON storage.objects;
DROP POLICY IF EXISTS "Public read access for shared-fund-trails" ON storage.objects;
