-- Optional update for existing Astra Ledger installations. Does not modify financial records.
-- Allows retry-safe upsert only in the signed-in user's private attachment path.
DROP POLICY IF EXISTS "astra_attachments_update" ON storage.objects;
CREATE POLICY "astra_attachments_update" ON storage.objects
FOR UPDATE TO authenticated
USING (bucket_id = 'attachments' AND (storage.foldername(name))[1] = auth.uid()::text)
WITH CHECK (bucket_id = 'attachments' AND (storage.foldername(name))[1] = auth.uid()::text);
