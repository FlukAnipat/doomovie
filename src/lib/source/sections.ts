export const sourceSections = [
  "youtube",
  "netflix",
  "links",
  "uploads",
] as const;
export type SourceSection = (typeof sourceSections)[number];
const menus = {
  youtube: "youtube",
  netflix: "external",
  links: "url",
  uploads: "upload",
} as const;
export type SourceMenu = (typeof menus)[SourceSection];
export function sourceSection(pathname: string): SourceSection {
  const segment = pathname.split("/")[3];
  return sourceSections.find((value) => value === segment) ?? "youtube";
}
export function sourceMenu(section: SourceSection): SourceMenu {
  return menus[section];
}
