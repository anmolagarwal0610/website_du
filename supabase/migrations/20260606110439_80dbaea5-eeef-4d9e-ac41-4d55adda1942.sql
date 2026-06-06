DROP POLICY IF EXISTS "Case owners can view their result files" ON public.result_files;

CREATE POLICY "Case owners can view their result files"
  ON public.result_files
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.cases c
      WHERE c.id = result_files.case_id
        AND c.creator_id = auth.uid()
    )
  );