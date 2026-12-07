const photo = document.getElementById("birthday-photo");
const photoStatus = document.getElementById("photo-status");
const scene = document.querySelector(".birthday-scene");
const portraitCanvas = document.getElementById("portrait-canvas");
const portraitContext = portraitCanvas.getContext("2d");
const particleCanvas = document.getElementById("particle-canvas");
const particleContext = particleCanvas.getContext("2d");
const sampleCanvas = document.createElement("canvas");
const sampleContext = sampleCanvas.getContext("2d", { willReadFrequently: true });
const photoOverlayCanvas = document.createElement("canvas");
const photoOverlayContext = photoOverlayCanvas.getContext("2d");
const birthdayAudio = document.getElementById("birthday-audio");
const musicStatus = document.getElementById("music-status");
const characterSet = "1I7JLTFCZXYVKS2P3R5AUGD096B8QMW";
const additionalPhotoSources = [
  "assets/birthday-photo-2.jpg",
  "assets/birthday-photo-3.jpg",
  "assets/birthday-photo-4.jpg",
  "assets/birthday-photo-5.jpg",
  "assets/birthday-photo-6.jpg",
];
const photoEntries = [{
  source: photo.getAttribute("src"),
  image: photo,
  status: "loading",
}];
const sparkles = [];
const sparkleGroups = [[], [], []];
const sparkleColors = ["#fff0c4", "#b9f4ff", "#ffd1df"];
const ripples = [];
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const formationDuration = 1800;
const portraitCells = [];
for (const source of additionalPhotoSources) {
  const image = new Image();
  image.decoding = "async";
  const entry = { source, image, status: "loading" };
  image.addEventListener("load", () => {
    if (image.naturalWidth > 0) {
      preparePhotoEntry(entry, image);
    } else {
      entry.status = "missing";
      updatePhotoStatus();
    }
  }, { once: true });
  image.addEventListener("error", () => {
    entry.status = "missing";
    updatePhotoStatus();
  }, { once: true });
  image.src = source;
  photoEntries.push(entry);
}
let width = 1;
let height = 1;
let pixelRatio = 1;
let cellSize = 8;
let columns = 1;
let rows = 1;
let portraitCrop = null;
let formationStartedAt = 0;
let frameInterval = 1000 / 30;
let animationFrame = 0;
let lastFrameTime = 0;
let lastPointerAt = 0;
let resizeTimer = 0;
let musicAttempted = false;
let gestureFallbackReady = false;
let portraitImage = photo;
let activePhotoIndex = 0;
let photoOrder = [];
let photoOrderIndex = 0;
let photoSequenceStarted = false;
let photoSequenceTimer = 0;
let photoSequenceDeadline = 0;
let photoSequenceRemaining = 0;
const photoHoldDuration = 3000;

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function createSparkle() {
  const x = Math.random() * width;
  const y = Math.random() * height;
  return {
    x,
    y,
    previousX: x,
    previousY: y,
    velocityX: (Math.random() - 0.5) * 4,
    velocityY: -3 - Math.random() * 6,
    radius: 0.5 + Math.random() * 0.8,
    phase: Math.random() * Math.PI * 2,
    colorIndex: Math.floor(Math.random() * sparkleColors.length),
  };
}

function getImageDimensions(image) {
  return {
    width: image.naturalWidth || image.width,
    height: image.naturalHeight || image.height,
  };
}

function getPortraitCrop() {
  const { width: imageWidth, height: imageHeight } = getImageDimensions(portraitImage);
  const imageAspect = imageWidth / imageHeight;
  const viewportAspect = width / height;
  let sourceX = 0;
  let sourceY = 0;
  let sourceWidth = imageWidth;
  let sourceHeight = imageHeight;

  if (imageAspect > viewportAspect) {
    sourceWidth = imageHeight * viewportAspect;
    sourceX = (imageWidth - sourceWidth) / 2;
  } else {
    sourceHeight = imageWidth / viewportAspect;
    sourceY = (imageHeight - sourceHeight) * 0.42;
  }

  return { sourceX, sourceY, sourceWidth, sourceHeight };
}

function createPhotoThumbnail(image, targetWidth, targetHeight) {
  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, targetWidth, targetHeight);
  return canvas;
}

async function preparePhotoEntry(entry, image) {
  const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
  if (scale === 1) {
    entry.image = image;
    entry.status = "ready";
    updatePhotoStatus();
    return;
  }

  const targetWidth = Math.max(1, Math.round(image.naturalWidth * scale));
  const targetHeight = Math.max(1, Math.round(image.naturalHeight * scale));
  try {
    if (typeof createImageBitmap === "function") {
      entry.image = await createImageBitmap(image, {
        resizeWidth: targetWidth,
        resizeHeight: targetHeight,
        resizeQuality: "high",
      });
    } else {
      entry.image = createPhotoThumbnail(image, targetWidth, targetHeight);
    }
    entry.status = "ready";
  } catch (error) {
    console.error(`Could not downsample ${entry.source}; using the original image.`, error);
    try {
      entry.image = createPhotoThumbnail(image, targetWidth, targetHeight);
      entry.status = "ready";
    } catch (fallbackError) {
      console.error(`Could not prepare ${entry.source} for the portrait.`, fallbackError);
      entry.status = "missing";
    }
  }
  updatePhotoStatus();
}

function buildPhotoOverlay() {
  photoOverlayCanvas.width = Math.max(1, Math.round(width * pixelRatio));
  photoOverlayCanvas.height = Math.max(1, Math.round(height * pixelRatio));
  photoOverlayContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  photoOverlayContext.filter = "brightness(1.2) saturate(.9)";
  photoOverlayContext.drawImage(
    portraitImage,
    portraitCrop.sourceX,
    portraitCrop.sourceY,
    portraitCrop.sourceWidth,
    portraitCrop.sourceHeight,
    0,
    0,
    width,
    height,
  );
  photoOverlayContext.filter = "none";
  photoOverlayContext.setTransform(1, 0, 0, 1, 0, 0);
}

function buildPortraitGrid(timestamp) {
  if (!getImageDimensions(portraitImage).width) {
    portraitCells.length = 0;
    return;
  }

  const previousCells = new Map(
    portraitCells.map((cell) => [cell.gridIndex, cell]),
  );
  const targetCount = width < 640 ? 5000 : 8500;
  cellSize = clamp(Math.sqrt((width * height) / targetCount), 6.5, width < 640 ? 8.8 : 12.5);
  columns = Math.max(1, Math.ceil(width / cellSize));
  rows = Math.max(1, Math.ceil(height / cellSize));
  const cellWidth = width / columns;
  const cellHeight = height / rows;
  portraitCrop = getPortraitCrop();
  buildPhotoOverlay();

  sampleCanvas.width = columns;
  sampleCanvas.height = rows;
  sampleContext.drawImage(
    portraitImage,
    portraitCrop.sourceX,
    portraitCrop.sourceY,
    portraitCrop.sourceWidth,
    portraitCrop.sourceHeight,
    0,
    0,
    columns,
    rows,
  );
  const pixels = sampleContext.getImageData(0, 0, columns, rows).data;
  const centerX = width / 2;
  const centerY = height / 2;
  const scatterRadius = Math.hypot(width, height) * 0.64;
  portraitCells.length = 0;

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const pixelIndex = (row * columns + column) * 4;
      const red = pixels[pixelIndex];
      const green = pixels[pixelIndex + 1];
      const blue = pixels[pixelIndex + 2];
      const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722;

      if (luminance < 7) {
        continue;
      }

      const gridIndex = row * columns + column;
      const characterIndex = Math.round((luminance / 255) * (characterSet.length - 1));
      const enhancedLuminance = Math.pow(luminance / 255, 0.42) * 255;
      const colorScale = enhancedLuminance / Math.max(luminance, 1);
      const color = `rgb(${Math.round(clamp(red * colorScale, 0, 255))}, ${Math.round(clamp(green * colorScale, 0, 255))}, ${Math.round(clamp(blue * colorScale, 0, 255))})`;
      const targetX = (column + 0.5) * cellWidth;
      const targetY = (row + 0.5) * cellHeight;
      const angle = Math.random() * Math.PI * 2;
      const distance = scatterRadius * (0.28 + Math.random() * 0.68);
      const previousCell = previousCells.get(gridIndex);
      const startX = previousCell
        ? previousCell.x
        : centerX + Math.cos(angle) * distance;
      const startY = previousCell
        ? previousCell.y
        : centerY + Math.sin(angle) * distance;

      portraitCells.push({
        x: reducedMotion.matches ? targetX : startX,
        y: reducedMotion.matches ? targetY : startY,
        gridIndex,
        startX,
        startY,
        targetX,
        targetY,
        velocityX: 0,
        velocityY: 0,
        baseIndex: characterIndex,
        alpha: 0.78 + (luminance / 255) * 0.18,
        color,
        wavePhase: column * 0.15 + row * 0.11,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  formationStartedAt = reducedMotion.matches ? timestamp - formationDuration : timestamp;
}

function resizeCanvases() {
  const bounds = scene.getBoundingClientRect();
  width = Math.max(1, bounds.width);
  height = Math.max(1, bounds.height);
  pixelRatio = Math.min(window.devicePixelRatio || 1, width < 640 ? 1.25 : 1.5);
  frameInterval = 1000 / (width < 640 ? 30 : 45);

  for (const canvas of [portraitCanvas, particleCanvas]) {
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
  }
  portraitContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  particleContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

  const sparkleCount = Math.min(42, Math.max(14, Math.round((width * height) / 28000)));
  while (sparkles.length < sparkleCount) {
    sparkles.push(createSparkle());
  }
  sparkles.length = sparkleCount;
  for (const sparkle of sparkles) {
    sparkle.x = clamp(sparkle.x, 0, width);
    sparkle.y = clamp(sparkle.y, 0, height);
    sparkle.previousX = sparkle.x;
    sparkle.previousY = sparkle.y;
  }

  buildPortraitGrid(performance.now());
  lastFrameTime = 0;
  drawFrame(performance.now(), 0);
}

function renderPortrait(timestamp, deltaSeconds) {
  const progress = reducedMotion.matches
    ? 1
    : clamp((timestamp - formationStartedAt) / formationDuration, 0, 1);
  const ease = 1 - Math.pow(1 - progress, 3);
  portraitContext.clearRect(0, 0, width, height);
  if (photoOverlayCanvas.width > 0) {
    portraitContext.globalAlpha = ease * 0.38;
    portraitContext.drawImage(photoOverlayCanvas, 0, 0, width, height);
    portraitContext.globalAlpha = 1;
  }
  portraitContext.font = `${cellSize}px "Courier New", monospace`;
  portraitContext.textAlign = "center";
  portraitContext.textBaseline = "middle";

  for (const cell of portraitCells) {
    const dx = cell.targetX - cell.startX;
    const dy = cell.targetY - cell.startY;
    const distance = Math.hypot(dx, dy);
    const swirl = (1 - ease) * Math.min(30, distance * 0.06);
    const angle = cell.phase + timestamp * 0.0026;
    let x = cell.startX + dx * ease + Math.cos(angle) * swirl;
    let y = cell.startY + dy * ease + Math.sin(angle) * swirl;

    if (ease >= 1) {
      x = cell.targetX;
      y = cell.targetY;
    }

    for (const ripple of ripples) {
      const rippleProgress = clamp((timestamp - ripple.startedAt) / ripple.lifetime, 0, 1);
      const rippleX = cell.targetX - ripple.x;
      const rippleY = cell.targetY - ripple.y;
      const distanceSquared = rippleX * rippleX + rippleY * rippleY;
      if (distanceSquared > ripple.radius * ripple.radius) {
        continue;
      }

      const rippleDistance = Math.sqrt(distanceSquared);
      const waveFront = ripple.radius * rippleProgress;
      const bandWidth = ripple.radius * 0.2;
      const waveDistance = (rippleDistance - waveFront) / bandWidth;
      const influence = Math.exp(-waveDistance * waveDistance * 1.5)
        * Math.sin(rippleProgress * Math.PI);
      const displacement = influence * 22;
      const inverseDistance = rippleDistance > 0 ? 1 / rippleDistance : 0;
      x += rippleX * inverseDistance * displacement;
      y += rippleY * inverseDistance * displacement;
    }

    if (deltaSeconds > 0) {
      const accelerationX = (x - cell.x) * 34 - cell.velocityX * 9;
      const accelerationY = (y - cell.y) * 34 - cell.velocityY * 9;
      cell.velocityX += accelerationX * deltaSeconds;
      cell.velocityY += accelerationY * deltaSeconds;
      cell.x += cell.velocityX * deltaSeconds;
      cell.y += cell.velocityY * deltaSeconds;
    }

    const wave = Math.sin(cell.wavePhase - timestamp * 0.0032);
    const characterOffset = Math.round(wave * 3);
    const characterIndex = clamp(cell.baseIndex + characterOffset, 0, characterSet.length - 1);
    portraitContext.globalAlpha = cell.alpha * (0.78 + (wave + 1) * 0.11);
    portraitContext.fillStyle = cell.color;
    portraitContext.fillText(characterSet[characterIndex], cell.x, cell.y, cellSize * 1.15);
  }

  portraitContext.globalAlpha = 1;
}

function renderSparkles(timestamp, deltaSeconds) {
  for (const group of sparkleGroups) {
    group.length = 0;
  }

  for (const sparkle of sparkles) {
    if (deltaSeconds > 0) {
      sparkle.previousX = sparkle.x;
      sparkle.previousY = sparkle.y;
      sparkle.x += sparkle.velocityX * deltaSeconds;
      sparkle.y += sparkle.velocityY * deltaSeconds;

      if (sparkle.y < -8) {
        sparkle.y = height + 8;
        sparkle.x = Math.random() * width;
        sparkle.previousX = sparkle.x;
        sparkle.previousY = sparkle.y;
      }
    }
    sparkleGroups[sparkle.colorIndex].push(sparkle);
  }

  particleContext.clearRect(0, 0, width, height);
  for (let groupIndex = 0; groupIndex < sparkleGroups.length; groupIndex += 1) {
    const group = sparkleGroups[groupIndex];
    particleContext.beginPath();
    for (const sparkle of group) {
      particleContext.moveTo(sparkle.previousX, sparkle.previousY);
      particleContext.lineTo(sparkle.x, sparkle.y);
    }
    particleContext.globalAlpha = 0.14;
    particleContext.strokeStyle = sparkleColors[groupIndex];
    particleContext.lineWidth = 0.7;
    particleContext.stroke();

    particleContext.beginPath();
    for (const sparkle of group) {
      const pulse = 0.65 + (Math.sin(timestamp * 0.0025 + sparkle.phase) + 1) * 0.16;
      const radius = sparkle.radius * pulse;
      particleContext.moveTo(sparkle.x + radius, sparkle.y);
      particleContext.arc(sparkle.x, sparkle.y, radius, 0, Math.PI * 2);
    }
    particleContext.globalAlpha = 0.42;
    particleContext.fillStyle = sparkleColors[groupIndex];
    particleContext.fill();
  }

  for (let index = ripples.length - 1; index >= 0; index -= 1) {
    const ripple = ripples[index];
    const progress = clamp((timestamp - ripple.startedAt) / ripple.lifetime, 0, 1);
    if (progress >= 1) {
      ripples.splice(index, 1);
      continue;
    }

    particleContext.globalAlpha = Math.sin(progress * Math.PI) * 0.34;
    particleContext.strokeStyle = "#d9faff";
    particleContext.lineWidth = 1;
    particleContext.beginPath();
    particleContext.arc(ripple.x, ripple.y, ripple.radius * progress, 0, Math.PI * 2);
    particleContext.stroke();
  }
  particleContext.globalAlpha = 1;
}

function drawFrame(timestamp, deltaSeconds) {
  renderPortrait(timestamp, deltaSeconds);
  renderSparkles(timestamp, deltaSeconds);
}

function animate(timestamp) {
  animationFrame = 0;
  if (document.hidden) {
    return;
  }
  if (timestamp - lastFrameTime < frameInterval) {
    animationFrame = requestAnimationFrame(animate);
    return;
  }

  const deltaSeconds = lastFrameTime
    ? Math.min((timestamp - lastFrameTime) / 1000, 0.05)
    : frameInterval / 1000;
  lastFrameTime = timestamp;
  drawFrame(timestamp, reducedMotion.matches ? 0 : deltaSeconds);
  if (!reducedMotion.matches) {
    animationFrame = requestAnimationFrame(animate);
  }
}

function startAnimation() {
  if (document.hidden || reducedMotion.matches || animationFrame) {
    drawFrame(performance.now(), 0);
    return;
  }
  animationFrame = requestAnimationFrame(animate);
}

function shuffleNextPhotoOrder() {
  photoOrder = photoEntries
    .map((entry, index) => entry.status === "ready" && index !== activePhotoIndex ? index : -1)
    .filter((index) => index >= 0);

  for (let index = photoOrder.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [photoOrder[index], photoOrder[swapIndex]] = [photoOrder[swapIndex], photoOrder[index]];
  }
  photoOrderIndex = 0;
}

function showNextPhoto() {
  photoSequenceTimer = 0;
  photoSequenceRemaining = 0;
  if (document.hidden) {
    photoSequenceRemaining = (reducedMotion.matches ? 0 : formationDuration) + photoHoldDuration;
    return;
  }

  if (photoOrderIndex >= photoOrder.length) {
    shuffleNextPhotoOrder();
  }
  if (photoOrder.length === 0) {
    return;
  }

  activePhotoIndex = photoOrder[photoOrderIndex];
  photoOrderIndex += 1;
  portraitImage = photoEntries[activePhotoIndex].image;
  buildPortraitGrid(performance.now());
  startAnimation();
  scheduleNextPhoto((reducedMotion.matches ? 0 : formationDuration) + photoHoldDuration);
}

function scheduleNextPhoto(delay) {
  window.clearTimeout(photoSequenceTimer);
  photoSequenceTimer = 0;
  photoSequenceRemaining = delay;
  if (!photoSequenceStarted || document.hidden || photoEntries.filter((entry) => entry.status === "ready").length < 2) {
    return;
  }

  photoSequenceDeadline = performance.now() + delay;
  photoSequenceTimer = window.setTimeout(showNextPhoto, delay);
}

function pausePhotoSequence() {
  if (!photoSequenceTimer) {
    return;
  }
  window.clearTimeout(photoSequenceTimer);
  photoSequenceTimer = 0;
  photoSequenceRemaining = Math.max(0, photoSequenceDeadline - performance.now());
}

function resumePhotoSequence() {
  if (photoSequenceStarted && !photoSequenceTimer && photoSequenceRemaining > 0) {
    scheduleNextPhoto(photoSequenceRemaining);
  }
}

function addRipple(clientX, clientY) {
  if (reducedMotion.matches) {
    return;
  }

  const bounds = scene.getBoundingClientRect();
  ripples.push({
    x: clientX - bounds.left,
    y: clientY - bounds.top,
    radius: clamp(Math.min(width, height) * 0.18, 54, 120),
    startedAt: performance.now(),
    lifetime: 900,
  });
  if (ripples.length > 3) {
    ripples.shift();
  }
}

function updatePhotoStatus() {
  const pendingCount = photoEntries.filter((entry) => entry.status === "loading").length;
  const missingCount = photoEntries.filter((entry) => entry.status === "missing").length;
  if (pendingCount > 0) {
    photoStatus.textContent = "Loading birthday photos";
  } else if (missingCount > 0) {
    photoStatus.textContent = `Add ${missingCount} more photo${missingCount === 1 ? "" : "s"} in assets/`;
  } else {
    photoStatus.textContent = "";
  }

  if (photoEntries[0].status === "ready" && !photoSequenceStarted) {
    portraitImage = photo;
    activePhotoIndex = 0;
    buildPortraitGrid(performance.now());
    photoSequenceStarted = true;
    startAnimation();
    scheduleNextPhoto((reducedMotion.matches ? 0 : formationDuration) + photoHoldDuration);
  }

  if (
    photoSequenceStarted
    && !photoSequenceTimer
    && photoSequenceRemaining > 0
    && photoEntries.filter((entry) => entry.status === "ready").length > 1
  ) {
    scheduleNextPhoto(photoSequenceRemaining);
  }
}

function allowMusicOnFirstGesture() {
  if (gestureFallbackReady) {
    return;
  }

  gestureFallbackReady = true;
  const resumeMusic = () => {
    gestureFallbackReady = false;
    startBirthdayMusic();
  };
  window.addEventListener("pointerdown", resumeMusic, { once: true, passive: true });
  window.addEventListener("keydown", resumeMusic, { once: true });
}

async function startBirthdayMusic() {
  if (musicAttempted) {
    return;
  }

  musicAttempted = true;
  try {
    await birthdayAudio.play();
    musicStatus.textContent = "";
  } catch (error) {
    musicAttempted = false;
    if (error.name === "NotAllowedError") {
      musicStatus.textContent = "Tap anywhere to start the music.";
      allowMusicOnFirstGesture();
      return;
    }

    if (error.name === "NotSupportedError" || birthdayAudio.error) {
      musicStatus.textContent = "Could not play assets/birthday-song.mp3. Check that it is a browser-supported MP3.";
      return;
    }

    console.error("Could not start birthday music:", error);
  }
}

if (photo.complete) {
  if (photo.naturalWidth > 0) {
    preparePhotoEntry(photoEntries[0], photo);
  } else {
    photoEntries[0].status = "missing";
    updatePhotoStatus();
  }
} else {
  photo.addEventListener("load", () => {
    preparePhotoEntry(photoEntries[0], photo);
  }, { once: true });
  photo.addEventListener("error", () => {
    photoEntries[0].status = "missing";
    updatePhotoStatus();
  }, { once: true });
}

scene.addEventListener("pointerdown", (event) => {
  addRipple(event.clientX, event.clientY);
  lastPointerAt = performance.now();
}, { passive: true });

scene.addEventListener("pointermove", (event) => {
  if (event.pointerType === "touch" && event.buttons === 0) {
    return;
  }
  const now = performance.now();
  if (now - lastPointerAt < 140) {
    return;
  }
  addRipple(event.clientX, event.clientY);
  lastPointerAt = now;
}, { passive: true });

birthdayAudio.addEventListener("timeupdate", () => {
  if (birthdayAudio.currentTime >= 30) {
    birthdayAudio.pause();
    birthdayAudio.currentTime = 30;
  }
});

birthdayAudio.addEventListener("error", () => {
  if (birthdayAudio.error && birthdayAudio.error.code === MediaError.MEDIA_ERR_ABORTED) {
    return;
  }
  musicStatus.textContent = "Could not play assets/birthday-song.mp3. Check that it is a browser-supported MP3.";
});

window.addEventListener("resize", () => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    ripples.length = 0;
    resizeCanvases();
    startAnimation();
  }, 100);
}, { passive: true });

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (animationFrame) {
      cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    }
    lastFrameTime = 0;
    pausePhotoSequence();
    return;
  }
  startAnimation();
  resumePhotoSequence();
});

startBirthdayMusic();
resizeCanvases();
startAnimation();
