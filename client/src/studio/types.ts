import type { AppAst, AppPage, ThemePreset } from "@kritix/shared";

export interface StudioApp {
  id: string;
  workspaceId: string;
  creatorId?: string | null | undefined;
  name: string;
  slug: string;
  activeTheme: ThemePreset;
  version: number;
  ast: AppAst;
  pages?: AppPage[];
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}
