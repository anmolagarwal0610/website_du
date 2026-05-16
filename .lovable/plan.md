## Hide POI Raw Data section when there are no POIs

**File:** `src/pages/app/CaseAnalysisResults.tsx` (around lines 1836–1851)

Wrap the "Person of Interest Raw Data" card in a conditional so it only renders when `analysisData.poiFileCount > 0`.

### Change

Before:
```tsx
{/* Person of Interest Raw Data */}
<Card className="shadow-lg bg-gradient-to-br ...">
  ...
  Download All POI ({analysisData.poiFileCount} files)
  ...
</Card>
```

After:
```tsx
{analysisData.poiFileCount > 0 && (
  <Card className="shadow-lg bg-gradient-to-br ...">
    ...
  </Card>
)}
```

That's it — no other components, downloads, or counts are affected. The Interactive POI Visualizations card directly below already has its own `poiHtmlFiles.length > 0` guard, so no further changes are needed.