let effectMode = 0;
const container = document.getElementById('canvas-container');

const normalBtn = document.getElementById("normalBtn");
const effectBtn = document.getElementById("effectBtn");

function updateButtons() {
    if (effectMode) {
        effectBtn.style.opacity = "1.0";
        effectBtn.style.boxShadow = "0 0 10px #ff6600";
        normalBtn.style.opacity = "0.5";
        normalBtn.style.boxShadow = "none";
    } else {
        normalBtn.style.opacity = "1.0";
        normalBtn.style.boxShadow = "0 0 10px #666";
        effectBtn.style.opacity = "0.5";
        effectBtn.style.boxShadow = "none";
    }
}

normalBtn.addEventListener("click", () => {
    effectMode = 0;
    updateButtons();
    console.log("Switched to Normal mode");
});

effectBtn.addEventListener("click", () => {
    effectMode = 1;
    updateButtons();
    console.log("Switched to Effect mode");
});

// set initial button state
updateButtons();

// ---- Custom PLY Loader ----
async function loadGaussianPLY(url) {
    const response = await fetch(url);
    const buffer = await response.arrayBuffer();

    const headerText = new TextDecoder().decode(buffer.slice(0,1600));
    const headerEnd = headerText.indexOf("end_header");
            
    let headerLength = headerEnd + "end_header".length;
    headerLength++;// to account for one \n char at the end of the "end_header" line where the byte array starts
    const header = headerText.slice(0,headerEnd).split(/\r?\n/);
    const vertexCount = parseInt(header.find(l=>l.startsWith("element vertex")).split(" ")[2])
            
    const totalPropertiesFloat = 62;//one Vertex Data has->
    //3Pos,1Opacity,3Scale,4Rotation,48Color[3DirectColor like RGB & 45for HigherOrder variation based on view dir]
    const stride = totalPropertiesFloat * 4; //For the next Vertex Data

    const dv = new DataView(buffer,headerLength);
    const positions = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 3);
    const opacities = new Float32Array(vertexCount);

    //Loop through the entire buffer data
    for(let i=0;i<vertexCount;i++){
        const base = i * stride;

        //Extarct the position data
        const x = dv.getFloat32(base + 0,true);
        const y = dv.getFloat32(base + 4,true);
        const z = dv.getFloat32(base + 8,true);

        //skip Nan or random large numbers in the buffer data[some anomalies]
        if(!isFinite(x)||!isFinite(y)||!isFinite(z)){
          continue;
        }

        //push position data into the position array
        positions[i*3 + 0] = x;
        positions[i*3 + 1] = y* -1.0;
        positions[i*3 + 2] = z;

        //Color starts after skipping the nx ny and nz lines
        let r = dv.getFloat32(base + 24,true);
        let g = dv.getFloat32(base + 28,true);
        let b = dv.getFloat32(base + 32,true);

        //Normalize the colors between 0 and 1
        r = Math.min(Math.max((r * 0.5) + 0.5, 0), 1);
        g = Math.min(Math.max((g * 0.5) + 0.5, 0), 1);
        b = Math.min(Math.max((b * 0.5) + 0.5, 0), 1);

        colors[i*3+0] = r;
        colors[i*3+1] = g;
        colors[i*3+2] = b;

        //get the opacity
        const opacity = dv.getFloat32(base + 216,true);
        opacities[i]=Math.min(Math.max(opacity, 0), 1.0);
    }

    return {positions,colors,opacities};
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, container.clientWidth / container.clientHeight, 0.1, 1000);
camera.position.set(0,0,5);

const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setSize(container.clientWidth, container.clientHeight);
container.appendChild(renderer.domElement);

const controls = new THREE.OrbitControls(camera,renderer.domElement);

// --- Vertex and Fragment Shaders ---
const vertexShader = `
    attribute vec3 color;
    attribute float opacity;

    uniform float size;
    uniform int effectMode;
    uniform vec2 mouse;

    varying vec3 vColor;
    varying float vOpacity;

    void main() {
        vColor = color;
        vOpacity = opacity;

        vec3 pos = position;

        // project position into NDC (screen space)
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        vec4 proj = projectionMatrix * mvPosition;
        vec2 ndc = proj.xy / proj.w;

        // compute direction from mouse to point
        vec2 dir = ndc - mouse;

        // magnetic repulsion
        float dist = length(dir);
        float strength = 0.05 / (dist + 0.01); // falloff
        pos.xy += normalize(dir) * strength;

        mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_PointSize = size * (5.0 / -mvPosition.z);
        if(effectMode==1){
            gl_Position = projectionMatrix * mvPosition;
        }
        if(effectMode==0){
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    }
`;

const fragmentShader = `
    varying vec3 vColor;
    varying float vOpacity;

    void main() {
        gl_FragColor = vec4(vColor, vOpacity);
    }
`;

//Load the PLY
const cloudGroup = new THREE.Group();
let material = null;
loadGaussianPLY("truck.ply").then(({positions,colors,opacities})=>{
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position",new THREE.BufferAttribute(positions,3));
    geometry.setAttribute("color",new THREE.BufferAttribute(colors,3));
    geometry.setAttribute("opacity",new THREE.BufferAttribute(opacities,1));

    material =  new THREE.ShaderMaterial({
        uniforms:{
            size : {value:2.0},
            effectMode : {value:0},
            mouse : {value: new THREE.Vector2(0.0, 0.0)}
        },
        vertexShader: vertexShader,
        fragmentShader: fragmentShader,
    });

    const points =  new THREE.Points(geometry,material);
    cloudGroup.add(points);
    scene.add(cloudGroup);
    cloudGroup.position.set(0, 0, 0);
});

//Helpers
const axesHelper = new THREE.AxesHelper(5);   // size 5 units
scene.add(axesHelper);

const gridHelper = new THREE.GridHelper(100, 100); // size 20, 20 divisions
scene.add(gridHelper);

//Fucntion to make sprite text
function makeTextSprite(message) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    context.font = "50px Arial";
    context.fillStyle = "white";
    context.textAlign = "center";
    context.fillText(message, canvas.width / 2, canvas.height / 2);

    const texture = new THREE.CanvasTexture(canvas);
    const spriteMaterial = new THREE.SpriteMaterial({ map: texture, transparent: true });
    const sprite = new THREE.Sprite(spriteMaterial);

    sprite.scale.set(0.5, 0.25, 1); // adjust size of text
    return sprite;
}

//Add camera helpers from json file
function loadCameras(){
    fetch('truck.json')
    .then(response => {
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response.json();
    })
    .then(jsonData => {
        jsonData.forEach((cameraData, index) => {
            // 1. Calculate Field of View (FOV)
            const vfov = 2 * Math.atan(cameraData.height / (2 * cameraData.fy)) * (180 / Math.PI);

            // Create Perspective Camera
            const camera_view = new THREE.PerspectiveCamera(
                vfov,
                cameraData.width / cameraData.height,
                0.1,
                100
            );

            // Position
            camera_view.position.set(
                cameraData.position[0],
                cameraData.position[1],
                cameraData.position[2]
            );

            // Rotation matrix from JSON
            const rotationMatrix = new THREE.Matrix4();
            rotationMatrix.fromArray([
                cameraData.rotation[0][0], cameraData.rotation[1][0], cameraData.rotation[2][0], 0,
                cameraData.rotation[0][1], cameraData.rotation[1][1], cameraData.rotation[2][1], 0,
                cameraData.rotation[0][2], cameraData.rotation[1][2], cameraData.rotation[2][2], 0,
                0, 0, 0, 1
            ]);

            // 🔄 Fix: convert from CV convention to Three.js
            const cvToThree = new THREE.Matrix4().makeRotationY(Math.PI);
            rotationMatrix.multiply(cvToThree);

            camera_view.setRotationFromMatrix(rotationMatrix);

            // Create helper
            const helper = new THREE.CameraHelper(camera_view);

            // Wrap in a group so we can scale down
            const group = new THREE.Group();
            group.add(helper);

            // Tiny frustum scale
            group.scale.set(0.001, 0.001, 0.001);

            // Unique color
            helper.material.color.set(0xff0000);

            // Place group with camera transform
            group.position.copy(camera_view.position);
            group.setRotationFromMatrix(rotationMatrix);

            scene.add(group);

            // --- Text Label (c1, c2, ...) ---
            const label = makeTextSprite("C" + (index + 1));
            label.position.set(
                camera_view.position.x,
                camera_view.position.y + 0.15, // slightly above camera
                camera_view.position.z
            );
            scene.add(label);
        });
    })
    .catch(error => console.error('Error loading JSON:', error));
}

// loadCameras()


//add mouse move event
window.addEventListener('mousemove', (event)=>{
    // Get the position and size of the canvas container
    const rect = container.getBoundingClientRect();

    // Calculate mouse position relative to the container
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    // Normalize coordinates to the [-1, 1] range for the shader
    const normalizedX = (x / rect.width) * 2 - 1;
    const normalizedY = -(y / rect.height) * 2 + 1;
    material.uniforms.mouse.value.set(normalizedX,normalizedY);
});

function animate(){
    requestAnimationFrame(animate);
    if (material) {material.uniforms.effectMode.value = effectMode;}
    controls.update();
    renderer.render(scene,camera);
}

animate();