// Who a piece is by, as people see it. A piece the forge grew from a guest's wish
// is by whoever wished it: its vibe.yaml author is only the GitHub account the
// forge builds under. Any other piece is by its author's GitHub login.
// wishedBy comes from the piece's lineage.json (engine/server/lineage.js).
export const byline = ({ author, wishedBy }) => wishedBy || `@${author}`;
