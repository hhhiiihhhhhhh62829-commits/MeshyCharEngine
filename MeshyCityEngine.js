import * as THREE from 'https://esm.sh/three@0.160.0';
import { GLTFExporter } from 'https://esm.sh/three@0.160.0/examples/jsm/exporters/GLTFExporter.js';

export class MeshyCityEngine {
    constructor(scene) {
        this.scene = scene;
        this.cityGroup = new THREE.Group();
        this.cityGroup.name = 'MeshyCarXCity';
        this.scene.add(this.cityGroup);

        this.roadCurves = [];
        this.highwayCurve = null;
        this.lampLights = [];
    }

    /**
     * Generates a procedural road texture with lane markings, crosswalks, and asphalt grain.
     */
    createRoadTexture(lanes = 4) {
        const w = 1024;
        const h = 1024;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');

        // Dark asphalt base
        ctx.fillStyle = '#23262b';
        ctx.fillRect(0, 0, w, h);

        // Asphalt micro-grain
        for (let i = 0; i < 16000; i++) {
            const x = Math.random() * w;
            const y = Math.random() * h;
            const v = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
            ctx.fillStyle = v;
            ctx.fillRect(x, y, 2, 2);
        }

        // Outer edge lines
        ctx.fillStyle = '#e5e7eb';
        ctx.fillRect(w * 0.05, 0, 10, h);
        ctx.fillRect(w * 0.95 - 10, 0, 10, h);

        // Center divider line(s)
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(w * 0.5 - 8, 0, 6, h);
        ctx.fillRect(w * 0.5 + 2, 0, 6, h);

        // Dashed lane markings
        ctx.fillStyle = 'rgba(243, 244, 246, 0.85)';
        const lanePositions = lanes >= 4 ? [0.275, 0.725] : [0.25, 0.75];
        for (const frac of lanePositions) {
            for (let y = 0; y < h; y += 128) {
                ctx.fillRect(w * frac - 4, y + 16, 8, 64);
            }
        }

        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(1, 24);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    /**
     * Generates a procedural building facade with lit/unlit windows for day/night contrast.
     */
    createBuildingFacadeTexture(baseHex = '#2a303c', litChance = 0.35) {
        const w = 512;
        const h = 1024;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = baseHex;
        ctx.fillRect(0, 0, w, h);

        // Vertical structural columns & horizontal floor spandrels
        const cols = 8;
        const rows = 24;
        const padX = 14;
        const padY = 10;
        const cellW = w / cols;
        const cellH = h / rows;

        // Seeded-ish pseudo-randomness per cell
        let seed = 1337;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };

        for (let r = 1; r < rows - 1; r++) {
            for (let c = 0; c < cols; c++) {
                const x = c * cellW + padX * 0.5;
                const y = r * cellH + padY * 0.5;
                const winW = cellW - padX;
                const winH = cellH - padY;

                const isLit = rand() < litChance;
                if (isLit) {
                    const warm = rand() > 0.25;
                    ctx.fillStyle = warm ? '#ffe4a3' : '#bfe3ff';
                } else {
                    ctx.fillStyle = '#11161f';
                }
                ctx.fillRect(x, y, winW, winH);
            }
        }

        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    /**
     * Sweeps a ribbon road mesh along a 3D CatmullRomCurve3.
     */
    _createSweptRoadMesh(curve, width = 14, thickness = 0.22, segments = 220, material, name = 'RoadRibbon') {
        const geo = new THREE.BufferGeometry();
        const positions = [];
        const uvs = [];
        const indices = [];

        const up = new THREE.Vector3(0, 1, 0);
        const tangent = new THREE.Vector3();
        const right = new THREE.Vector3();
        const pt = new THREE.Vector3();

        for (let i = 0; i <= segments; i++) {
            const u = i / segments;
            curve.getPointAt(u, pt);
            curve.getTangentAt(u, tangent).normalize();
            right.crossVectors(tangent, up).normalize();

            const leftPos = pt.clone().addScaledVector(right, -width * 0.5);
            const rightPos = pt.clone().addScaledVector(right, width * 0.5);

            // Top left, Top right
            positions.push(leftPos.x, leftPos.y, leftPos.z);
            positions.push(rightPos.x, rightPos.y, rightPos.z);

            uvs.push(0, u * (curve.getLength() / width));
            uvs.push(1, u * (curve.getLength() / width));
        }

        for (let i = 0; i < segments; i++) {
            const a = i * 2;
            const b = a + 1;
            const c = a + 2;
            const d = a + 3;
            indices.push(a, c, b, b, c, d);
        }

        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();

        const mesh = new THREE.Mesh(geo, material);
        mesh.receiveShadow = true;
        mesh.castShadow = thickness > 0.1;
        mesh.name = name;
        this.cityGroup.add(mesh);
        return mesh;
    }

    /**
     * Builds the main street grid, boulevard loop, and elevated highway flyover with support piers.
     */
    buildRoadNetwork(options = {}) {
        const {
            roadWidth = 14,
            highwayHeight = 6.8,
            highwayWidth = 12
        } = options;

        const roadTex = this.createRoadTexture(4);
        const roadMat = new THREE.MeshPhysicalMaterial({
            map: roadTex,
            roughness: 0.42,
            metalness: 0.05,
            clearcoat: 0.18,
            clearcoatRoughness: 0.28
        });

        // Ground base plane
        const groundGeo = new THREE.PlaneGeometry(360, 360, 1, 1);
        groundGeo.rotateX(-Math.PI / 2);
        const groundMat = new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.92 });
        const groundMesh = new THREE.Mesh(groundGeo, groundMat);
        groundMesh.position.y = -0.04;
        groundMesh.receiveShadow = true;
        this.cityGroup.add(groundMesh);

        // Main outer & inner driving loop
        const mainLoop = new THREE.CatmullRomCurve3([
            new THREE.Vector3(-42, 0.02, -42),
            new THREE.Vector3(0, 0.02, -46),
            new THREE.Vector3(42, 0.02, -42),
            new THREE.Vector3(48, 0.02, 0),
            new THREE.Vector3(42, 0.02, 42),
            new THREE.Vector3(0, 0.02, 48),
            new THREE.Vector3(-42, 0.02, 42),
            new THREE.Vector3(-48, 0.02, 0)
        ], true);
        this.roadCurves.push(mainLoop);
        this._createSweptRoadMesh(mainLoop, roadWidth, 0.05, 240, roadMat, 'MainCityLoop');

        // Cross-city avenue
        const crossRoad = new THREE.CatmullRomCurve3([
            new THREE.Vector3(-65, 0.02, 0),
            new THREE.Vector3(-22, 0.02, 4),
            new THREE.Vector3(22, 0.02, -4),
            new THREE.Vector3(65, 0.02, 0)
        ], false);
        this.roadCurves.push(crossRoad);
        this._createSweptRoadMesh(crossRoad, roadWidth * 0.9, 0.05, 140, roadMat, 'CrossCityAvenue');

        // Elevated Highway Flyover (CarX Street style overpass & ramp)
        const highwayCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(-75, 0.05, -24),
            new THREE.Vector3(-42, highwayHeight * 0.55, -22),
            new THREE.Vector3(-12, highwayHeight, -16),
            new THREE.Vector3(24, highwayHeight, -12),
            new THREE.Vector3(54, highwayHeight * 0.5, -18),
            new THREE.Vector3(82, 0.05, -24)
        ], false);
        this.highwayCurve = highwayCurve;
        this._createSweptRoadMesh(highwayCurve, highwayWidth, 0.35, 220, roadMat, 'ElevatedHighwayFlyover');

        // Support piers under elevated highway sections above ground
        const pierMat = new THREE.MeshStandardMaterial({ color: 0x4b525e, roughness: 0.78, metalness: 0.1 });
        const pierGeo = new THREE.BoxGeometry(0.9, 1, 0.9);
        for (let i = 1; i < 14; i++) {
            const u = i / 14;
            const pt = highwayCurve.getPointAt(u);
            if (pt.y > 1.4) {
                const pier = new THREE.Mesh(pierGeo, pierMat);
                pier.scale.set(1.1, pt.y, 1.1);
                pier.position.set(pt.x, pt.y * 0.5, pt.z);
                pier.castShadow = true;
                pier.receiveShadow = true;
                this.cityGroup.add(pier);
            }
        }

        return this.roadCurves;
    }

    /**
     * Populates city blocks with high-rise & mid-rise buildings, rooftops, and glowing windows.
     */
    buildCityDistricts(options = {}) {
        const {
            buildingCount = 68,
            minHeight = 10,
            maxHeight = 52
        } = options;

        const facadeTextures = [
            this.createBuildingFacadeTexture('#252b36', 0.42),
            this.createBuildingFacadeTexture('#2f2a33', 0.32),
            this.createBuildingFacadeTexture('#1f2d38', 0.48)
        ];

        const roofMat = new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.85, metalness: 0.2 });
        const baseBoxGeo = new THREE.BoxGeometry(1, 1, 1);
        const crownGeo = new THREE.BoxGeometry(0.72, 0.12, 0.72);

        let placed = 0;
        let attempts = 0;
        let seed = 4242;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };

        while (placed < buildingCount && attempts < buildingCount * 8) {
            attempts++;
            const x = (rand() - 0.5) * 130;
            const z = (rand() - 0.5) * 130;

            // Keep clear of center spawn/drift plaza and main road corridors
            const distCenter = Math.hypot(x, z);
            if (distCenter < 14) continue;
            if (Math.abs(Math.abs(x) - 44) < 10 || Math.abs(Math.abs(z) - 44) < 10) continue;
            if (Math.abs(z) < 9.5) continue;

            const w = 7.5 + rand() * 9.5;
            const d = 7.5 + rand() * 9.5;
            const h = minHeight + Math.pow(rand(), 1.35) * (maxHeight - minHeight);

            const tex = facadeTextures[placed % facadeTextures.length];
            const mat = new THREE.MeshStandardMaterial({
                map: tex,
                emissiveMap: tex,
                emissive: new THREE.Color(0xffd28a),
                emissiveIntensity: 0.55,
                roughness: 0.35,
                metalness: 0.35
            });

            const bGroup = new THREE.Group();
            bGroup.position.set(x, 0, z);

            const body = new THREE.Mesh(baseBoxGeo, mat);
            body.scale.set(w, h, d);
            body.position.y = h * 0.5;
            body.castShadow = true;
            body.receiveShadow = true;
            bGroup.add(body);

            // Architectural roof crown / mechanical penthouse
            const crown = new THREE.Mesh(crownGeo, roofMat);
            crown.scale.set(w, h, d);
            crown.position.y = h + h * 0.06;
            crown.castShadow = true;
            bGroup.add(crown);

            this.cityGroup.add(bGroup);
            placed++;
        }

        return placed;
    }

    /**
     * Adds instanced streetlights, concrete barriers, and neon billboards along the main road loop.
     */
    buildStreetProps(options = {}) {
        const {
            propSpacing = 12,
            roadWidth = 14
        } = options;

        const curve = this.roadCurves[0];
        if (!curve) return;

        const totalLen = curve.getLength();
        const count = Math.floor(totalLen / propSpacing);

        // 1. Instanced Streetlight Poles + Emissive Lamps
        const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 5.6, 8);
        const poleMat = new THREE.MeshStandardMaterial({ color: 0x2d333b, metalness: 0.8, roughness: 0.3 });
        const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, count);
        poleInst.castShadow = true;

        const bulbGeo = new THREE.SphereGeometry(0.24, 12, 12);
        const bulbMat = new THREE.MeshStandardMaterial({
            color: 0xfff1cc,
            emissive: 0xffb84d,
            emissiveIntensity: 2.4
        });
        const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, count);

        // 2. Instanced Concrete Barriers along inner/outer road edge
        const barrierGeo = new THREE.BoxGeometry(0.45, 0.85, 3.2);
        const barrierMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.82 });
        const barrierInst = new THREE.InstancedMesh(barrierGeo, barrierMat, count);
        barrierInst.castShadow = true;
        barrierInst.receiveShadow = true;

        // 3. Instanced Neon Billboards along every 4th pole
        const billboardCount = Math.floor(count / 4);
        const boardGeo = new THREE.BoxGeometry(4.2, 2.0, 0.25);
        const boardMat = new THREE.MeshStandardMaterial({
            color: 0x111827,
            emissive: 0x00d9ff,
            emissiveIntensity: 1.4,
            roughness: 0.2
        });
        const boardInst = new THREE.InstancedMesh(boardGeo, boardMat, billboardCount);

        const dummy = new THREE.Object3D();
        const pt = new THREE.Vector3();
        const tangent = new THREE.Vector3();
        const right = new THREE.Vector3();
        const up = new THREE.Vector3(0, 1, 0);

        let bIdx = 0;
        for (let i = 0; i < count; i++) {
            const u = i / count;
            curve.getPointAt(u, pt);
            curve.getTangentAt(u, tangent).normalize();
            right.crossVectors(tangent, up).normalize();

            const side = i % 2 === 0 ? 1 : -1;
            const edgeOffset = side * (roadWidth * 0.5 + 0.65);

            // Streetlight
            dummy.position.set(
                pt.x + right.x * edgeOffset,
                pt.y + 2.8,
                pt.z + right.z * edgeOffset
            );
            dummy.rotation.set(0, Math.atan2(tangent.x, tangent.z), 0);
            dummy.scale.setScalar(1);
            dummy.updateMatrix();
            poleInst.setMatrixAt(i, dummy.matrix);

            // Lamp head overhanging road slightly
            dummy.position.set(
                pt.x + right.x * (edgeOffset - side * 0.7),
                pt.y + 5.55,
                pt.z + right.z * (edgeOffset - side * 0.7)
            );
            dummy.updateMatrix();
            bulbInst.setMatrixAt(i, dummy.matrix);

            // Concrete barrier
            dummy.position.set(
                pt.x + right.x * (side * (roadWidth * 0.5 + 0.25)),
                pt.y + 0.42,
                pt.z + right.z * (side * (roadWidth * 0.5 + 0.25))
            );
            dummy.rotation.set(0, Math.atan2(tangent.x, tangent.z), 0);
            dummy.updateMatrix();
            barrierInst.setMatrixAt(i, dummy.matrix);

            // Billboard
            if (i % 4 === 0 && bIdx < billboardCount) {
                dummy.position.set(
                    pt.x + right.x * (side * (roadWidth * 0.5 + 3.2)),
                    pt.y + 4.2,
                    pt.z + right.z * (side * (roadWidth * 0.5 + 3.2))
                );
                dummy.rotation.set(0, Math.atan2(tangent.x, tangent.z) + Math.PI * 0.5, 0);
                dummy.updateMatrix();
                boardInst.setMatrixAt(bIdx, dummy.matrix);
                bIdx++;
            }
        }

        poleInst.instanceMatrix.needsUpdate = true;
        bulbInst.instanceMatrix.needsUpdate = true;
        barrierInst.instanceMatrix.needsUpdate = true;
        boardInst.instanceMatrix.needsUpdate = true;

        this.cityGroup.add(poleInst, bulbInst, barrierInst, boardInst);
    }

    /**
     * Generates a complete CarX Street-style driving city in one call.
     */
    buildFullCity(options = {}) {
        const {
            roadWidth = 14,
            highwayHeight = 6.8,
            buildingCount = 68,
            propSpacing = 12
        } = options;

        this.buildRoadNetwork({ roadWidth, highwayHeight });
        this.buildCityDistricts({ buildingCount });
        this.buildStreetProps({ propSpacing, roadWidth });
        return this.cityGroup;
    }

    exportGLB(filename = 'meshy_carx_city.glb') {
        const exporter = new GLTFExporter();
        exporter.parse(
            this.cityGroup,
            (gltf) => {
                const blob = new Blob([gltf], { type: 'model/gltf-binary' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = filename;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
            },
            (err) => console.error('City GLB Export Error:', err),
            { binary: true }
        );
    }
                                                             }
              
