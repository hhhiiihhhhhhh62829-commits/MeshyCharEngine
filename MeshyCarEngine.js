import * as THREE from 'https://esm.sh/three@0.160.0';
import { GLTFExporter } from 'https://esm.sh/three@0.160.0/examples/jsm/exporters/GLTFExporter.js';

export class MeshyCarEngine {
    constructor(scene) {
        this.scene = scene;
        this.carGroup = new THREE.Group();
        this.carGroup.name = 'MeshyHighPolyCar';
        this.scene.add(this.carGroup);
        this.wheels = [];
    }

    /**
     * Car paint shader with metallic flakes, deep clearcoat, and crisp reflections.
     */
    createCarPaintMaterial(options = {}) {
        const {
            color = 0xb81d24,
            metalness = 0.78,
            roughness = 0.22,
            clearcoat = 1.0,
            clearcoatRoughness = 0.06
        } = options;

        // Procedural metallic flake bump map
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 6500; i++) {
            const x = Math.random() * size;
            const y = Math.random() * size;
            const bright = Math.random() > 0.5;
            ctx.fillStyle = bright ? 'rgba(235,235,235,0.45)' : 'rgba(40,40,40,0.45)';
            ctx.fillRect(x, y, 1.5, 1.5);
        }

        const flakeBump = new THREE.CanvasTexture(canvas);
        flakeBump.wrapS = flakeBump.wrapT = THREE.RepeatWrapping;
        flakeBump.repeat.set(28, 28);

        return new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(color),
            metalness,
            roughness,
            clearcoat,
            clearcoatRoughness,
            bumpMap: flakeBump,
            bumpScale: 0.0018,
            envMapIntensity: 1.45
        });
    }

    /**
     * Evaluates parametric sports/GT car profile along normalized length t in [-1, 1]
     * (z from -length/2 [rear] to +length/2 [front]) and lateral s in [0, 1] (center to outer edge).
     */
    _sampleCarSurface(t, s, sideSign, specs) {
        const {
            length = 4.55,
            width = 1.96,
            wheelbase = 2.72,
            wheelRadius = 0.36,
            archWidth = 0.84,
            archHeight = 0.42
        } = specs;

        const z = t * (length * 0.5);
        const halfW = width * 0.5;

        // Longitudinal roof/hood/deck height spine
        // t = -1 (rear), -0.45 (rear glass/cabin peak), +0.15 (windshield base), +0.85 (nose), +1.0 (front bumper)
        let spineY;
        if (t < -0.55) {
            // Rear deck & subtle spoiler rise
            const k = (t + 1.0) / 0.45;
            spineY = 0.78 + Math.sin(k * Math.PI * 0.5) * 0.14;
        } else if (t < -0.05) {
            // Cabin roof arch
            const k = (t + 0.55) / 0.5;
            spineY = 0.92 + Math.sin(k * Math.PI) * 0.34;
        } else if (t < 0.45) {
            // Windshield slope down to cowl
            const k = (t + 0.05) / 0.5;
            spineY = THREE.MathUtils.lerp(0.92, 0.76, Math.pow(k, 0.85));
        } else {
            // Sculpted hood & nose taper
            const k = Math.min(1, (t - 0.45) / 0.55);
            spineY = THREE.MathUtils.lerp(0.76, 0.54, Math.pow(k, 1.35));
        }

        // Lateral width taper (narrows at front nose & rear tail, flares at haunches/shoulders)
        const noseTaper = t > 0.55 ? 1.0 - Math.pow((t - 0.55) / 0.45, 1.8) * 0.24 : 1.0;
        const tailTaper = t < -0.65 ? 1.0 - Math.pow((-0.65 - t) / 0.35, 1.7) * 0.16 : 1.0;
        const shoulderFlare = Math.exp(-Math.pow((t + 0.22) * 2.4, 2)) * 0.065;
        const localHalfW = halfW * noseTaper * tailTaper + shoulderFlare * s;

        // Cross-section from centerline (s=0) to lower rocker/splitter (s=1)
        const angle = s * Math.PI * 0.52;
        const xMag = Math.sin(angle) * localHalfW;
        const sillY = 0.17 + Math.abs(t) * 0.04;
        let y = THREE.MathUtils.lerp(spineY, sillY, Math.pow(s, 1.18));

        // Subtle side crease / character line along flanks
        if (s > 0.55 && s < 0.92 && Math.abs(t) < 0.72) {
            const crease = Math.sin(((s - 0.55) / 0.37) * Math.PI) * 0.018;
            y += crease;
        }

        // Wheel arch cutouts at front & rear axle Z positions
        const frontZ = wheelbase * 0.5;
        const rearZ = -wheelbase * 0.5;
        const dzFront = Math.abs(z - frontZ);
        const dzRear = Math.abs(z - rearZ);

        const applyArch = (dz) => {
            if (dz < archWidth * 0.5 && s > 0.35) {
                const nx = dz / (archWidth * 0.5);
                const archCurve = Math.sqrt(Math.max(0, 1.0 - nx * nx));
                const archTopY = wheelRadius + archHeight * 0.25 + archCurve * (archHeight * 0.75);
                const sMask = THREE.MathUtils.smoothstep(s, 0.45, 0.85);
                if (y < archTopY) {
                    y = THREE.MathUtils.lerp(y, archTopY, sMask * 0.85);
                }
            }
        };

        applyArch(dzFront);
        applyArch(dzRear);

        return new THREE.Vector3(sideSign * xMag, y, z);
    }

    /**
     * Builds an ultra-high-density parametric body shell (default ~350k-700k+ triangles).
     * Increase uSegs and vSegs to push triangle count well past 1,000,000+.
     */
    buildBodyShell(options = {}) {
        const {
            uSegs = 460, // Lengthwise resolution
            vSegs = 220, // Cross-section resolution (per side)
            paintMaterial = this.createCarPaintMaterial(),
            specs = {}
        } = options;

        const mergedSpecs = {
            length: 4.55,
            width: 1.96,
            wheelbase: 2.72,
            wheelRadius: 0.36,
            archWidth: 0.84,
            archHeight: 0.42,
            ...specs
        };

        const group = new THREE.Group();
        group.name = 'CarBodyShellGroup';

        for (const sideSign of [-1, 1]) {
            const cols = vSegs + 1;
            const rows = uSegs + 1;
            const vertCount = cols * rows;
            const positions = new Float32Array(vertCount * 3);
            const uvs = new Float32Array(vertCount * 2);

            let pIdx = 0;
            let uvIdx = 0;

            for (let iu = 0; iu < rows; iu++) {
                const t = (iu / uSegs) * 2.0 - 1.0; // -1 to +1
                for (let iv = 0; iv < cols; iv++) {
                    const s = iv / vSegs; // 0 to 1
                    const pt = this._sampleCarSurface(t, s, sideSign, mergedSpecs);
                    positions[pIdx++] = pt.x;
                    positions[pIdx++] = pt.y;
                    positions[pIdx++] = pt.z;

                    uvs[uvIdx++] = iu / uSegs;
                    uvs[uvIdx++] = s;
                }
            }

            const indices = new Uint32Array(uSegs * vSegs * 6);
            let iIdx = 0;
            for (let iu = 0; iu < uSegs; iu++) {
                for (let iv = 0; iv < vSegs; iv++) {
                    const a = iu * cols + iv;
                    const b = (iu + 1) * cols + iv;
                    const c = (iu + 1) * cols + (iv + 1);
                    const d = iu * cols + (iv + 1);

                    if (sideSign > 0) {
                        indices[iIdx++] = a;
                        indices[iIdx++] = c;
                        indices[iIdx++] = b;
                        indices[iIdx++] = a;
                        indices[iIdx++] = d;
                        indices[iIdx++] = c;
                    } else {
                        indices[iIdx++] = a;
                        indices[iIdx++] = b;
                        indices[iIdx++] = c;
                        indices[iIdx++] = a;
                        indices[iIdx++] = c;
                        indices[iIdx++] = d;
                    }
                }
            }

            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
            geo.setIndex(new THREE.BufferAttribute(indices, 1));
            geo.computeVertexNormals();

            const mesh = new THREE.Mesh(geo, paintMaterial);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.name = sideSign > 0 ? 'BodyShell_Right' : 'BodyShell_Left';
            group.add(mesh);
        }

        this.carGroup.add(group);
        return group;
    }

    /**
     * Builds a dense multi-spoke wheel, tire with tread grooves, brake disc, and caliper.
     */
    buildWheelAssembly(options = {}) {
        const {
            position = [0.86, 0.36, 1.36],
            tireRadius = 0.36,
            tireWidth = 0.25,
            rimRadius = 0.24,
            spokeCount = 14,
            radialSegs = 128,
            tireMat = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.85, metalness: 0.05 }),
            rimMat = new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 0.92, roughness: 0.16 }),
            caliperMat = new THREE.MeshStandardMaterial({ color: 0xd92626, metalness: 0.4, roughness: 0.32 })
        } = options;

        const wheelRoot = new THREE.Group();
        wheelRoot.position.set(...position);

        // Rotate cylinder/lathe axis to align with X axle
        const axleGroup = new THREE.Group();
        axleGroup.rotation.z = Math.PI * 0.5;
        wheelRoot.add(axleGroup);

        // 1. High-density tire carcass
        const tireGeo = new THREE.CylinderGeometry(tireRadius, tireRadius, tireWidth, radialSegs, 24, false);
        const pos = tireGeo.attributes.position;
        const v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i);
            const r = Math.hypot(v.x, v.z);
            if (r > 0.001) {
                const yNorm = Math.abs(v.y) / (tireWidth * 0.5); // 0 center, 1 sidewall edge
                // Round tire shoulders and carve tread grooves on outer tread band
                const shoulderBulge = (1.0 - Math.pow(yNorm, 2.6)) * 0.016;
                const angle = Math.atan2(v.z, v.x);
                const treadGroove = yNorm < 0.78 ? Math.sin(angle * 48) * 0.003 : 0;
                const targetR = tireRadius + shoulderBulge - treadGroove;
                v.x = (v.x / r) * targetR;
                v.z = (v.z / r) * targetR;
                // Taper sidewall slightly inward toward rim
                if (yNorm > 0.65) {
                    v.y *= 1.0 - (yNorm - 0.65) * 0.12;
                }
                pos.setXYZ(i, v.x, v.y, v.z);
            }
        }
        tireGeo.computeVertexNormals();
        const tireMesh = new THREE.Mesh(tireGeo, tireMat);
        tireMesh.castShadow = true;
        tireMesh.receiveShadow = true;
        axleGroup.add(tireMesh);

        // 2. Alloy rim barrel + center hub
        const barrelGeo = new THREE.CylinderGeometry(rimRadius, rimRadius, tireWidth * 0.78, radialSegs, 1, true);
        const barrelMesh = new THREE.Mesh(barrelGeo, rimMat);
        barrelMesh.castShadow = true;
        axleGroup.add(barrelMesh);

        const hubGeo = new THREE.CylinderGeometry(rimRadius * 0.24, rimRadius * 0.26, tireWidth * 0.84, 48);
        const hubMesh = new THREE.Mesh(hubGeo, rimMat);
        axleGroup.add(hubMesh);

        // 3. High-poly sculpted spokes
        const spokeLen = rimRadius * 0.78;
        const spokeGeo = new THREE.BoxGeometry(0.016, tireWidth * 0.16, spokeLen, 4, 4, 16);
        for (let s = 0; s < spokeCount; s++) {
            const angle = (s / spokeCount) * Math.PI * 2;
            const spoke = new THREE.Mesh(spokeGeo, rimMat);
            spoke.position.set(
                Math.cos(angle) * (rimRadius * 0.56),
                tireWidth * 0.28,
                Math.sin(angle) * (rimRadius * 0.56)
            );
            spoke.rotation.y = -angle + Math.PI * 0.5;
            spoke.castShadow = true;
            axleGroup.add(spoke);
        }

        // 4. Brake rotor & caliper
        const rotorGeo = new THREE.CylinderGeometry(rimRadius * 0.72, rimRadius * 0.72, 0.024, 96);
        const rotorMat = new THREE.MeshStandardMaterial({ color: 0x8b929a, metalness: 0.9, roughness: 0.35 });
        const rotorMesh = new THREE.Mesh(rotorGeo, rotorMat);
        rotorMesh.position.y = tireWidth * 0.08;
        axleGroup.add(rotorMesh);

        const caliperGeo = new THREE.BoxGeometry(0.085, 0.065, 0.14, 4, 4, 4);
        const caliperMesh = new THREE.Mesh(caliperGeo, caliperMat);
        caliperMesh.position.set(rimRadius * 0.52, tireWidth * 0.14, 0.14);
        caliperMesh.rotation.y = 0.35;
        axleGroup.add(caliperMesh);

        this.carGroup.add(wheelRoot);
        this.wheels.push({ wheelRoot, axleGroup });
        return wheelRoot;
    }

    /**
     * Builds all 4 wheels + underbody/chassis + dark glass canopy insert.
     */
    buildCompleteCar(options = {}) {
        const {
            uSegs = 520,
            vSegs = 240,
            wheelRadialSegs = 144,
            spokeCount = 16,
            paintColor = 0xb81d24,
            caliperColor = 0xe0b020
        } = options;

        const specs = {
            length: 4.55,
            width: 1.96,
            wheelbase: 2.72,
            wheelRadius: 0.36,
            archWidth: 0.84,
            archHeight: 0.42
        };

        const paintMat = this.createCarPaintMaterial({ color: paintColor });
        const caliperMat = new THREE.MeshStandardMaterial({ color: caliperColor, metalness: 0.45, roughness: 0.28 });

        this.buildBodyShell({ uSegs, vSegs, paintMaterial: paintMat, specs });

        const trackX = specs.width * 0.445;
        const axleZ = specs.wheelbase * 0.5;
        const wheelCoords = [
            [trackX, specs.wheelRadius, axleZ],
            [-trackX, specs.wheelRadius, axleZ],
            [trackX, specs.wheelRadius, -axleZ],
            [-trackX, specs.wheelRadius, -axleZ]
        ];

        for (const pos of wheelCoords) {
            this.buildWheelAssembly({
                position: pos,
                tireRadius: specs.wheelRadius,
                spokeCount,
                radialSegs: wheelRadialSegs,
                caliperMat
            });
        }

        // Dark tinted glass greenhouse & undertray
        const glassMat = new THREE.MeshPhysicalMaterial({
            color: 0x0b1017,
            roughness: 0.06,
            metalness: 0.1,
            clearcoat: 1.0,
            clearcoatRoughness: 0.04,
            reflectivity: 0.95
        });

        const cabinGeo = new THREE.SphereGeometry(0.72, 96, 64);
        cabinGeo.scale(0.92, 0.44, 1.35);
        const cabinMesh = new THREE.Mesh(cabinGeo, glassMat);
        cabinMesh.position.set(0, 0.92, -0.18);
        cabinMesh.castShadow = true;
        this.carGroup.add(cabinMesh);

        const chassisMat = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.8, metalness: 0.3 });
        const floorGeo = new THREE.BoxGeometry(specs.width * 0.82, 0.08, specs.length * 0.86, 64, 4, 128);
        const floorMesh = new THREE.Mesh(floorGeo, chassisMat);
        floorMesh.position.set(0, 0.16, 0);
        floorMesh.castShadow = true;
        floorMesh.receiveShadow = true;
        this.carGroup.add(floorMesh);

        return this.carGroup;
    }

    /**
     * Logs exact total triangle and vertex counts across the entire car assembly.
     */
    getStats() {
        let triangles = 0;
        let vertices = 0;
        this.carGroup.traverse((obj) => {
            if (obj.isMesh && obj.geometry) {
                const geo = obj.geometry;
                const posAttr = geo.attributes.position;
                if (posAttr) vertices += posAttr.count;
                if (geo.index) {
                    triangles += geo.index.count / 3;
                } else if (posAttr) {
                    triangles += posAttr.count / 3;
                }
            }
        });
        return { triangles: Math.round(triangles), vertices };
    }

    /**
     * Rotates wheels based on travel distance and steers front wheels.
     */
    updateWheels(speed = 0, steerAngle = 0, delta = 0.016, wheelRadius = 0.36) {
        const angularVel = (speed * delta) / wheelRadius;
        for (let i = 0; i < this.wheels.length; i++) {
            const w = this.wheels[i];
            w.axleGroup.rotation.x += angularVel;
            // Front two wheels are indices 0 and 1
            if (i < 2) {
                w.wheelRoot.rotation.y = steerAngle;
            }
        }
    }

    exportGLB(filename = 'meshy_highpoly_car.glb') {
        const exporter = new GLTFExporter();
        exporter.parse(
            this.carGroup,
            (gltf) => {
                const blob = new Blob([gltf], { type: 'model/gltf-binary' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            },
            (err) => console.error('GLB Export Failed:', err),
            { binary: true }
        );
    }
                           }
          
