// Neon Air Draw - AI Spatial Interface
// Core Application Logic

const videoElement = document.getElementById('input-video');
const canvasElement = document.getElementById('draw-canvas');
const canvasCtx = canvasElement.getContext('2d');
const cursorCanvas = document.getElementById('cursor-canvas');
const cursorCtx = cursorCanvas.getContext('2d');
const loadingOverlay = document.getElementById('loading');

const colorBtns = document.querySelectorAll('.color-btn');
const brushSizeInput = document.getElementById('brush-size');
const glowIntensityInput = document.getElementById('glow-intensity');
const btnClear = document.getElementById('btn-clear');
const btnSave = document.getElementById('btn-save');

let currentColor = '#ff00ff';
let brushSize = 8;
let glowIntensity = 25;

let isDrawing = false;
let lastCanvasPt = null;

let isManipulating = false;
let prevLeftCenter = null;
let prevLeftSize = null;
let prevLeftAngle = null;

let canvasTransform = new DOMMatrix();
// Crucial for matrix mappings to align with screen coordinates
canvasElement.style.transformOrigin = '0 0';

// Setup UI
colorBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        colorBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentColor = btn.dataset.color;
    });
});

brushSizeInput.addEventListener('input', (e) => {
    brushSize = parseInt(e.target.value);
});

glowIntensityInput.addEventListener('input', (e) => {
    glowIntensity = parseInt(e.target.value);
});

btnClear.addEventListener('click', () => {
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    canvasTransform = new DOMMatrix();
    canvasElement.style.transform = `matrix(1, 0, 0, 1, 0, 0)`;
});

btnSave.addEventListener('click', () => {
    const link = document.createElement('a');
    link.download = 'neon-art.png';
    link.href = canvasElement.toDataURL();
    link.click();
});

// Resize Handling
function resizeCanvas() {
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = canvasElement.width;
    tempCanvas.height = canvasElement.height;
    const tempCtx = tempCanvas.getContext('2d');
    if (canvasElement.width > 0) {
        tempCtx.drawImage(canvasElement, 0, 0);
    }

    canvasElement.width = window.innerWidth;
    canvasElement.height = window.innerHeight;
    cursorCanvas.width = window.innerWidth;
    cursorCanvas.height = window.innerHeight;

    if (tempCanvas.width > 0) {
        canvasCtx.drawImage(tempCanvas, 0, 0);
    }
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas(); // Ensure canvases are sized properly before starting

// MediaPipe Setup
const hands = new Hands({locateFile: (file) => {
  return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
}});

hands.setOptions({
  maxNumHands: 2,
  modelComplexity: 1,
  minDetectionConfidence: 0.7,
  minTrackingConfidence: 0.7
});

hands.onResults(onResults);

const camera = new Camera(videoElement, {
  onFrame: async () => {
    await hands.send({image: videoElement});
  },
  width: 1280,
  height: 720
});

camera.start().then(() => {
    loadingOverlay.classList.add('hidden');
});

function drawCursor(ctx, x, y, color, size, glow) {
    ctx.beginPath();
    ctx.arc(x, y, size / 2, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    if (glow > 0) {
        ctx.shadowBlur = glow;
        ctx.shadowColor = color;
        // reset to avoid accumulating
        ctx.fill();
        ctx.shadowBlur = 0;
    }
}

function onResults(results) {
    cursorCtx.clearRect(0, 0, cursorCanvas.width, cursorCanvas.height);
    
    let rightHand = null;
    let leftHand = null;
    
    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        for (let i = 0; i < results.multiHandLandmarks.length; i++) {
            const landmarks = results.multiHandLandmarks[i];
            const handedness = results.multiHandedness[i].label; // "Left" or "Right"
            
            // Draw skeleton on cursor canvas
            drawConnectors(cursorCtx, landmarks, HAND_CONNECTIONS, {color: 'rgba(255,255,255,0.1)', lineWidth: 1});
            drawLandmarks(cursorCtx, landmarks, {color: 'rgba(255,255,255,0.3)', lineWidth: 1, radius: 2});
            
            if (handedness === 'Left') {
                leftHand = landmarks;
            } else {
                rightHand = landmarks;
            }
        }
    }
    
    // Handle Left Hand (Manipulation)
    if (leftHand) {
        const thumbTip = leftHand[4];
        const indexTip = leftHand[8];
        const wrist = leftHand[0];
        const mcp = leftHand[9]; // Middle finger MCP

        const w = cursorCanvas.width;
        const h = cursorCanvas.height;

        const tx = (1 - thumbTip.x) * w;
        const ty = thumbTip.y * h;
        const ix = (1 - indexTip.x) * w;
        const iy = indexTip.y * h;
        const wx = (1 - wrist.x) * w;
        const wy = wrist.y * h;
        const mx = (1 - mcp.x) * w;
        const my = mcp.y * h;

        const pinchDist = Math.hypot(tx - ix, ty - iy);
        const isLeftPinching = pinchDist < 40;
        
        drawCursor(cursorCtx, ix, iy, '#00ffff', 8, 10);
        drawCursor(cursorCtx, tx, ty, '#00ffff', 8, 10);
        
        if (isLeftPinching) {
            const cx = (tx + ix) / 2;
            const cy = (ty + iy) / 2;
            drawCursor(cursorCtx, cx, cy, '#ffffff', 12, 20); // highlight grab
            
            const handSize = Math.hypot(mx - wx, my - wy);
            const handAngle = Math.atan2(my - wy, mx - wx);
            
            if (!isManipulating) {
                isManipulating = true;
                prevLeftCenter = {x: cx, y: cy};
                prevLeftSize = handSize;
                prevLeftAngle = handAngle;
            } else {
                const deltaX = cx - prevLeftCenter.x;
                const deltaY = cy - prevLeftCenter.y;
                const scaleRatio = handSize / prevLeftSize;
                const deltaAngle = handAngle - prevLeftAngle;
                
                let t = new DOMMatrix();
                t.translateSelf(cx, cy);
                t.translateSelf(deltaX, deltaY);
                t.scaleSelf(scaleRatio);
                t.rotateSelf(deltaAngle * 180 / Math.PI);
                t.translateSelf(-cx, -cy);
                
                canvasTransform = t.multiply(canvasTransform);
                canvasElement.style.transform = `matrix(${canvasTransform.a}, ${canvasTransform.b}, ${canvasTransform.c}, ${canvasTransform.d}, ${canvasTransform.e}, ${canvasTransform.f})`;
                
                prevLeftCenter = {x: cx, y: cy};
                prevLeftSize = handSize;
                prevLeftAngle = handAngle;
            }
        } else {
            isManipulating = false;
        }
    } else {
        isManipulating = false;
    }
    
    // Handle Right Hand (Drawing)
    if (rightHand) {
        const thumbTip = rightHand[4];
        const indexTip = rightHand[8];

        const w = cursorCanvas.width;
        const h = cursorCanvas.height;

        const tx = (1 - thumbTip.x) * w;
        const ty = thumbTip.y * h;
        const ix = (1 - indexTip.x) * w;
        const iy = indexTip.y * h;

        const pinchDist = Math.hypot(tx - ix, ty - iy);
        const isRightPinching = pinchDist < 40;

        let screenX, screenY;
        
        if (isRightPinching) {
            screenX = (tx + ix) / 2;
            screenY = (ty + iy) / 2;
            drawCursor(cursorCtx, screenX, screenY, '#ffffff', brushSize * 1.5, glowIntensity);
            
            // Inverse map screen coordinates to matrix-transformed canvas coordinates
            let inverse = canvasTransform.inverse();
            let pt = new DOMPoint(screenX, screenY);
            let canvasPt = pt.matrixTransform(inverse);
            
            if (!isDrawing) {
                isDrawing = true;
                lastCanvasPt = canvasPt;
            } else {
                canvasCtx.beginPath();
                canvasCtx.moveTo(lastCanvasPt.x, lastCanvasPt.y);
                canvasCtx.lineTo(canvasPt.x, canvasPt.y);
                canvasCtx.strokeStyle = currentColor;
                canvasCtx.lineWidth = brushSize;
                canvasCtx.lineCap = 'round';
                canvasCtx.lineJoin = 'round';
                
                if (glowIntensity > 0) {
                    canvasCtx.shadowBlur = glowIntensity;
                    canvasCtx.shadowColor = currentColor;
                }
                
                canvasCtx.stroke();
                canvasCtx.shadowBlur = 0; // reset
                
                lastCanvasPt = canvasPt;
            }
        } else {
            isDrawing = false;
            // Just show index finger as hover cursor
            drawCursor(cursorCtx, ix, iy, currentColor, brushSize, glowIntensity);
        }
    } else {
        isDrawing = false;
    }
}
