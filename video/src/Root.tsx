import React from "react";
import { Composition } from "remotion";
import { FILM_FRAMES, Film } from "./film/Film";
import { VOICE_FRAMES, Voice } from "./voice/Voice";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="Voice" component={Voice} durationInFrames={VOICE_FRAMES} fps={60} width={1920} height={1080} defaultProps={{ clean: false }} />
    <Composition id="Film" component={Film} durationInFrames={FILM_FRAMES} fps={60} width={1920} height={1080} />
  </>
);
