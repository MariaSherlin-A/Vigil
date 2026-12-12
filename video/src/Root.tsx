import React from "react";
import { Composition } from "remotion";
import { FILM_FRAMES, Film } from "./film/Film";
import { VOICE_FRAMES, Voice } from "./voice/Voice";
import { Film3 } from "./v3/Film3";
import { V3_FRAMES } from "./v3/frames";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="Voice" component={Voice} durationInFrames={VOICE_FRAMES} fps={60} width={1920} height={1080} defaultProps={{ clean: false }} />
    <Composition id="Film" component={Film} durationInFrames={FILM_FRAMES} fps={60} width={1920} height={1080} />
    <Composition id="FilmV3" component={Film3} durationInFrames={V3_FRAMES} fps={60} width={1920} height={1080} />
  </>
);
