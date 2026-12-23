# Creative: sizes, file types, real variations and a guided brief

**Why.** The composer offered four shapes, saved whatever the model returned
(PNG), and sent one identical prompt per variation, so four variations were
four copies of one idea.

## Decisions
- **Sizes** are named presets (shapes, social, web, email, logo, icon) plus a
  custom width and height. The model renders its nearest supported shape;
  AgentOS then crops and scales to the exact pixels. When the shapes differ,
  the prompt says what will be cropped.
- **File types.** SVG is real vector output, so it is limited to the models
  that draw vectors (GPT Image 2.6, Recraft V4.1, Ideogram Vector). PNG, JPG
  and WebP are converted locally with `sips` and `cwebp`. A failed conversion
  keeps the original, because it is already paid for.
- **Favicon pack** is built from one square image at download time: `.ico`,
  PNGs, web manifest, an HTML snippet, and the SVG when there is one.
- **Freedom** is `close`, `distinct` or `free`. Hermes writes one prompt per
  variation; if it is off or fails, fixed directions are added to the
  operator's own words. Callers that send no freedom behave as before.
- **Brief** is seven fields assembled into one prompt. Hex codes and the avoid
  list are put back if a rewrite drops them (free play may change colours,
  never the avoid list).

## Approaches considered
- *A separate tool per asset kind (logo maker, favicon maker):* more screens
  for the same request. Rejected.
- *Higgsfield's exact `size` parameter:* one model only, and unverified.
  Rejected in favour of local cropping, which works for every model.
- *Presets on the existing composer:* chosen.
