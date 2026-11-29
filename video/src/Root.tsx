import React from "react";
import { Composition } from "remotion";
import { FILM_FRAMES, Film } from "./film/Film";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="Film" component={Film} durationInFrames={FILM_FRAMES} fps={60} width={1920} height={1080} />
  </>
);
