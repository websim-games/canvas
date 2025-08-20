(async () => {
    if (window.location.hostname.endsWith('.on.websim.com')) {
        try {
            const project = await window.websim.getCurrentProject();
            if (project && project.id) {
                window.location.href = `https://websim.com/p/${project.id}`;
                // Stop further script execution since we are redirecting
                return;
            }
        } catch (error) {
            console.error('Failed to get project for redirect:', error);
        }
    }
})();

import { marked } from 'marked';
import DOMPurify from 'dompurify';

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const pixelSize = 5;
const gridSize = 100;

// Initialize pixel state arrays
let basePixelState = Array(gridSize).fill().map(() => Array(gridSize).fill('#ffffff')); // From comments
let userPixelState = Array(gridSize).fill().map(() => Array(gridSize).fill(null)); // User's current layer
let pixelAuthors = Array(gridSize).fill().map(() => Array(gridSize).fill(null)); // Track pixel authors

let currentColor = '#ff7675';
let isDrawing = false;
let lastDrawPosition = null; // Store last grid position
let pixelCount = 0;
let creditCount = 0;
let brushSize = 1;

// Set up canvas scaling
ctx.imageSmoothingEnabled = false;

// UI elements
const pixelCountEl = document.getElementById('pixel-count');
const creditCountEl = document.getElementById('credit-count');
const postBtn = document.getElementById('post-btn');
const clearBtn = document.getElementById('clear-btn');
const inspectBtn = document.getElementById('inspect-btn');

// Color palette
document.querySelectorAll('.color-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentColor = btn.dataset.color;
    });
});

// Brush size buttons
document.querySelectorAll('.brush-size-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.brush-size-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        brushSize = parseInt(btn.dataset.size, 10);
    });
});

// Update credit display
function updateCredits() {
    // Recalculate pixelCount by comparing user changes to the base state
    let changedPixelCount = 0;
    for (let y = 0; y < gridSize; y++) {
        for (let x = 0; x < gridSize; x++) {
            // A pixel counts if the user has changed it AND it's different from the base
            if (userPixelState[y][x] !== null && userPixelState[y][x] !== basePixelState[y][x]) {
                changedPixelCount++;
            }
        }
    }
    pixelCount = changedPixelCount;

    pixelCountEl.textContent = pixelCount;
    // Only calculate a cost if there are changed pixels
    const totalCost = pixelCount > 0 ? Math.max(10, Math.ceil(pixelCount * 0.5)) : 0;
    creditCountEl.textContent = totalCost;
    postBtn.disabled = pixelCount === 0;
}

// Set a single pixel in the user layer without re-rendering
function setSinglePixel(gridX, gridY, color) {
    if (gridX >= 0 && gridX < gridSize && gridY >= 0 && gridY < gridSize) {
        // Check current color at this position
        const currentPixelColor = userPixelState[gridY][gridX] || basePixelState[gridY][gridX];
        
        // Only draw if the new color is different
        if (color !== currentPixelColor) {
            userPixelState[gridY][gridX] = color;
            
            // If the user painted the pixel back to its original color,
            // reset it to null in the user layer so it's not counted as a change.
            if (userPixelState[gridY][gridX] === basePixelState[gridY][gridX]) {
                userPixelState[gridY][gridX] = null;
            }
            return true; // Pixel was changed
        }
    }
    return false; // Pixel was not changed
}

// Set a pixel (or brush area) in the user layer
function setPixel(gridX, gridY, color) {
    let changed = false;
    const offset = Math.floor((brushSize - 1) / 2);
    for (let i = 0; i < brushSize; i++) {
        for (let j = 0; j < brushSize; j++) {
            if (setSinglePixel(gridX - offset + i, gridY - offset + j, color)) {
                changed = true;
            }
        }
    }
    return changed;
}

// Draw a line between two points on the grid using Bresenham's algorithm
function drawLine(x1, y1, x2, y2, color) {
    let changed = false;
    let dx = Math.abs(x2 - x1);
    let dy = Math.abs(y2 - y1);
    let sx = (x1 < x2) ? 1 : -1;
    let sy = (y1 < y2) ? 1 : -1;
    let err = dx - dy;

    while(true) {
        if (setPixel(x1, y1, color)) {
            changed = true;
        }

        if ((x1 === x2) && (y1 === y2)) break;
        let e2 = 2 * err;
        if (e2 > -dy) { err -= dy; x1 += sx; }
        if (e2 < dx) { err += dx; y1 += sy; }
    }
    return changed;
}

// Draw pixel (user layer)
function drawPixel(x, y, color) {
    const gridX = Math.floor(x / pixelSize);
    const gridY = Math.floor(y / pixelSize);
    
    let changed = false;

    if (isDrawing && lastDrawPosition) {
        changed = drawLine(lastDrawPosition.x, lastDrawPosition.y, gridX, gridY, color);
    } else {
        changed = setPixel(gridX, gridY, color);
    }
    
    lastDrawPosition = { x: gridX, y: gridY };

    if (changed) {
        updateCredits();
        renderCanvas();
    }
}

// Render canvas (base + user layers)
function renderCanvas() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < gridSize; y++) {
        for (let x = 0; x < gridSize; x++) {
            // Show user pixel if exists, otherwise base pixel
            const color = userPixelState[y][x] || basePixelState[y][x];
            ctx.fillStyle = color;
            ctx.fillRect(x * pixelSize, y * pixelSize, pixelSize, pixelSize);
        }
    }
}

// Encode user pixels for comment
function encodePixels() {
    const pixels = [];
    for (let y = 0; y < gridSize; y++) {
        for (let x = 0; x < gridSize; x++) {
            if (userPixelState[y][x] !== null) {
                // Convert 6-digit hex to 3-digit
                const color = userPixelState[y][x];
                const threeDigit = color.length === 7 ? 
                    `#${color[1]}${color[3]}${color[5]}` : color;
                pixels.push(`${x},${y},${threeDigit}`);
            }
        }
    }
    return `PIXELS:${pixels.join(';')}`;
}

// Decode pixels from comment text
function decodePixels(text) {
    if (!text) return [];
    
    const match = text.match(/PIXELS:((?:[0-9]+,[0-9]+,#[0-9a-fA-F]{3,6};?)*)/);
    if (!match || !match[1]) return [];
    
    const pixelData = match[1].trim();
    if (!pixelData) return [];
    
    // Split by semicolon, but filter out any empty strings that might result from a trailing semicolon
    return pixelData.split(';').filter(p => p).map(pixel => {
        const [x, y, color] = pixel.split(',');
        if (!color) return null; // handle cases where pixel data is malformed.
        
        let fullColor = color;
        // Expand 3-digit hex to 6-digit
        if (color.length === 4) { // e.g., #d33
            fullColor = `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`;
        }
        return { x: parseInt(x), y: parseInt(y), color: fullColor };
    }).filter(p => p && !isNaN(p.x) && !isNaN(p.y) && p.color);
}

// Load comments and render valid pixels
async function loadComments() {
    try {
        const project = await window.websim.getCurrentProject();
        
        // Reset base layer and authors
        basePixelState = Array(gridSize).fill().map(() => Array(gridSize).fill('#ffffff'));
        pixelAuthors = Array(gridSize).fill().map(() => Array(gridSize).fill(null));
        
        let cursor = null;
        let hasNextPage = true;
        let allComments = [];
        
        // Collect all comments first
        while (hasNextPage) {
            const url = cursor ? 
                `/api/v1/projects/${project.id}/comments?after=${cursor}` : 
                `/api/v1/projects/${project.id}/comments`;
            
            const response = await fetch(url);
            const data = await response.json();
            
            allComments.push(...data.comments.data);
            
            hasNextPage = data.comments.meta.has_next_page;
            if (hasNextPage && data.comments.data.length > 0) {
                cursor = data.comments.meta.end_cursor;
            }
        }
        
        // Apply pixels from oldest to newest (reverse chronological order)
        allComments.reverse();
        
        for (const commentData of allComments) {
            const comment = commentData.comment;
            if (!comment.raw_content) continue; // Skip if no content
            
            const pixels = decodePixels(comment.raw_content);
            
            if (pixels.length > 0) {
                // Check if comment has tip (credits)
                const hasCredits = comment.card_data?.type === 'tip_comment';
                const creditsSpent = comment.card_data?.credits_spent || 0;
                
                // Only render pixels if they have been paid for
                const paidFor = creditsSpent >= Math.max(10, Math.ceil(pixels.length * 0.5));

                const validPixels = hasCredits && paidFor ? pixels : [];
                
                for (const pixel of validPixels) {
                    if (pixel.x >= 0 && pixel.x < gridSize && pixel.y >= 0 && pixel.y < gridSize) {
                        basePixelState[pixel.y][pixel.x] = pixel.color;
                        pixelAuthors[pixel.y][pixel.x] = comment.author?.username || 'anonymous';
                    }
                }
            }
        }
        
        renderCanvas();
    } catch (error) {
        console.error('Error loading comments:', error);
    }
}

// Post pixels as comment
async function postPixels() {
    if (pixelCount === 0) return;
    
    // Recalculate cost just before posting to be safe
    const totalCost = pixelCount > 0 ? Math.max(10, Math.ceil(pixelCount * 0.5)) : 0;
    
    const pixelData = encodePixels();
    
    try {
        await window.websim.postComment({
            content: `Posted ${pixelCount} pixels!\n\n${pixelData}`,
            credits: totalCost
        });
        
        // Clear user layer after successful posting
        clearUserLayer();
    } catch (error) {
        console.error('Error posting pixels:', error);
    }
}

// Clear user layer
function clearUserLayer() {
    userPixelState = Array(gridSize).fill().map(() => Array(gridSize).fill(null));
    updateCredits();
    renderCanvas();
}

// Mouse events
canvas.addEventListener('mousedown', (e) => {
    isDrawing = true;
    if (inspectMode) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    drawPixel(x, y, currentColor);
});

canvas.addEventListener('mousemove', (e) => {
    if (inspectMode) {
        const pixel = getPixelFromMouse(e);
        if (pixel) {
            const { x, y } = pixel;
            const author = pixelAuthors[y][x] || 'original canvas';
            
            if (lastHoveredPixel?.x !== x || lastHoveredPixel?.y !== y) {
                lastHoveredPixel = { x, y };
                
                tooltip.style.left = (e.clientX + 8) + 'px';
                tooltip.style.top = (e.clientY - 25) + 'px';
                tooltip.textContent = `${x},${y} by ${author}`;
                tooltip.style.display = 'block';
            }
        } else {
            tooltip.style.display = 'none';
            lastHoveredPixel = null;
        }
    } else if (isDrawing) {
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const x = (e.clientX - rect.left) * scaleX;
        const y = (e.clientY - rect.top) * scaleY;
        drawPixel(x, y, currentColor);
    }
});

canvas.addEventListener('mouseup', () => {
    isDrawing = false;
    lastDrawPosition = null;
});

// Touch events for mobile
canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (inspectMode) return;
    isDrawing = true;
    const touch = e.touches[0];
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (touch.clientX - rect.left) * scaleX;
    const y = (touch.clientY - rect.top) * scaleY;
    drawPixel(x, y, currentColor);
});

canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (!isDrawing || inspectMode) return;
    const touch = e.touches[0];
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (touch.clientX - rect.left) * scaleX;
    const y = (touch.clientY - rect.top) * scaleY;
    drawPixel(x, y, currentColor);
});

canvas.addEventListener('touchend', (e) => {
    e.preventDefault();
    isDrawing = false;
    lastDrawPosition = null;
});

// Button events
postBtn.addEventListener('click', postPixels);
clearBtn.addEventListener('click', clearUserLayer);
inspectBtn.addEventListener('click', toggleInspectMode);

// Listen for new comments
window.websim.addEventListener('comment:created', (data) => {
    // Reload comments when new ones are posted
    loadComments();
});

// Use dynamic sizing based on viewport
function resizeCanvas() {
    const container = document.querySelector('.canvas-container');
    const rightPanel = document.querySelector('.right-panel');
    const panelWidth = rightPanel.offsetWidth;
    const paddingAndGaps = 40 + 20; // container padding (20) + gap (20)

    const availableWidth = container.clientWidth - panelWidth - paddingAndGaps;
    const availableHeight = container.clientHeight - 20; // container padding
    
    const maxSize = Math.min(availableWidth, availableHeight);
    
    // Set size ensuring it's pixel-perfect for the grid
    const size = Math.floor(maxSize / gridSize) * gridSize;
    
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
}

// Update canvas dimensions to match grid size
canvas.width = gridSize * pixelSize;
canvas.height = gridSize * pixelSize;

// Initial setup
updateCredits();
loadComments().then(() => {
    // Resize canvas after comments (and thus pixel data) are loaded
    resizeCanvas();
    renderCanvas(); // Initial render
});

// Periodically fetch comments to keep the canvas updated
setInterval(loadComments, 15000);

// Create tooltip element
const tooltip = document.createElement('div');
tooltip.style.cssText = `
    position: absolute;
    background: rgba(0, 0, 0, 0.8);
    color: white;
    padding: 4px 6px;
    border-radius: 2px;
    font-size: 11px;
    pointer-events: none;
    z-index: 1000;
    display: none;
`;
document.body.appendChild(tooltip);

// Track inspect mode
let inspectMode = false;
let lastHoveredPixel = null;

// Toggle inspect mode function
function toggleInspectMode() {
    inspectMode = !inspectMode;
    inspectBtn.textContent = inspectMode ? 'Draw' : 'Inspect';
    updateCursor();
    if (!inspectMode) {
        tooltip.style.display = 'none';
        lastHoveredPixel = null;
    }
}

// Get pixel position from mouse coordinates
function getPixelFromMouse(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = Math.floor((e.clientX - rect.left) * scaleX / pixelSize);
    const y = Math.floor((e.clientY - rect.top) * scaleY / pixelSize);
    
    if (x >= 0 && x < gridSize && y >= 0 && y < gridSize) {
        return { x, y };
    }
    return null;
}

// Show tooltip on hover in inspect mode
canvas.addEventListener('mousemove', (e) => {
    if (inspectMode) {
        const pixel = getPixelFromMouse(e);
        if (pixel) {
            const { x, y } = pixel;
            const author = pixelAuthors[y][x] || 'original canvas';
            
            if (lastHoveredPixel?.x !== x || lastHoveredPixel?.y !== y) {
                lastHoveredPixel = { x, y };
                
                tooltip.style.left = (e.clientX + 8) + 'px';
                tooltip.style.top = (e.clientY - 25) + 'px';
                tooltip.textContent = `${x},${y} by ${author}`;
                tooltip.style.display = 'block';
            }
        } else {
            tooltip.style.display = 'none';
            lastHoveredPixel = null;
        }
    }
});

// Hide tooltip when mouse leaves canvas
canvas.addEventListener('mouseleave', () => {
    tooltip.style.display = 'none';
    lastHoveredPixel = null;
    // Stop drawing if mouse leaves canvas while button is pressed
    if (isDrawing) {
        isDrawing = false;
        lastDrawPosition = null;
    }
});

// Update cursor style based on inspect mode
function updateCursor() {
    canvas.style.cursor = inspectMode ? 'help' : 'crosshair';
}

// Listen for 'i' key to toggle inspect mode
document.addEventListener('keydown', (e) => {
    if (e.key === 'i') {
        toggleInspectMode();
    }
});

// Update cursor on mode changes
updateCursor();
