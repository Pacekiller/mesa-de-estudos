/// <reference path="../pb_data/types.d.ts" />

/**
 * 0.8.0 (M4): temas por mesa.
 *
 *   desks.look  aparência própria da mesa: { theme?, bg?, grid? } (ausente = a da conta).
 *               Os temas próprios ficam em users.prefs.themes, como o resto das preferências.
 */
migrate((app) => {
  const c = app.findCollectionByNameOrId("desks");
  c.fields.add(new JSONField({ name: "look", maxSize: 2000 }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("desks");
  c.fields.removeByName("look");
  app.save(c);
});
