---
'inlaytrace': minor
---

Round stretches are drawn as true arcs. Where part of an outline follows a circle within the tolerance, and joins the curves either side without a kink, it is now drawn as that arc (one cubic per quarter turn, with exact arc handles) where it was freely fitted cubics that were each slightly off round. Round parts come out round, often with fewer nodes and closer to the source: the sample badge traces with 9% fewer nodes. SVG writers that convert arcs, like the app's export, save them as `A` commands.
