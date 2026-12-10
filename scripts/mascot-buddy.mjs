// SPDX-FileCopyrightText: Copyright (c) 2026 MissionHub Open Source Community
// SPDX-License-Identifier: MIT

import { initMissionHubPetElement } from './missionhub-pet.mjs?v=20261210a';

export function initMascotPet(rootEl) {
  return initMissionHubPetElement(rootEl, {
    variant: 'classic',
    atlasUrl: './assets/mascot/pet-sprites.webp',
    contained: false,
    size: 132,
    mobileSize: 100,
    floorOffset: 50,
    mobileFloorOffset: 18,
    theme: 'light',
    accentColor: 'var(--c-ember)',
    zzzColor: 'var(--c-ink-2)',
  });
}
