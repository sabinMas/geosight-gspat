import type { GeoSightProject } from "@/lib/project";
import type { DrawnShape } from "@/types";

/**
 * True when a saved session holds work that isn't on the map already: shapes,
 * imported files or added map services. A place alone is nothing to restore;
 * the link has it, and it usually has the shapes too.
 */
export function hasWorkToRestore(project: GeoSightProject, shownShapes: DrawnShape[]): boolean {
  const shownIds = new Set(shownShapes.map((shape) => shape.id));
  return (
    (project.drawnShapes ?? []).some((shape) => !shownIds.has(shape.id)) ||
    (project.importedLayers ?? []).length > 0 ||
    (project.wmsLayers ?? []).length > 0 ||
    (project.wfsLayers ?? []).length > 0
  );
}
