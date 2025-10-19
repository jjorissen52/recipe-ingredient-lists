import { sqliteTable, text, primaryKey } from "drizzle-orm/sqlite-core";

export const recipes = sqliteTable(
  "recipes",
  {
    listPath: text("list_path").notNull(),
    slug: text("slug").notNull(),
    pdf: text("pdf"),
    ingredients: text("ingredients", { mode: "json" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.listPath, table.slug] }),
  }),
);
