import * as THREE from 'https://esm.sh/three@0.160.0';

export class MeshyInk25DEngine {
    constructor(scene, camera, renderer) {
        this.scene = scene;
        this.camera = camera;
        this.renderer = renderer;

        this.worldGroup = new THREE.Group();
        this.worldGroup.name = 'MeshyInk25DWorld';
        this.scene.add(this.worldGroup);

        this.entities = [];
        this.enemies = [];
        this.effects = [];
        this.floatingTexts = [];
        this.petals = null;

        this.hero = null;
        this.combo = 0;
        this.wave = 1;
        this.maxWaves = 5;
        this.hitstopTimer = 0;
        this.shakeIntensity = 0;
        this.elapsed = 0;

        this._gradientMap = this._createCelGradientMap();
        this._setupLighting();
        this._setup25DCamera();
    }

    /**
     * 3-step quantized toon/cel gradient map for crisp ink-anime shading.
     */
    _createCelGradientMap() {
        const data = new Uint8Array([
            78, 78, 78, 255,
            165, 165, 165, 255,
            255, 255, 255, 255
        ]);
        const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
        tex.minFilter = THREE.NearestFilter;
        tex.magFilter = THREE.NearestFilter;
        tex.needsUpdate = true;
        return tex;
    }

    _setupLighting() {
        const hemi = new THREE.HemisphereLight(0xffd6e7, 0x2a1f2d, 1.15);
        this.worldGroup.add(hemi);

        const dirLight = new THREE.DirectionalLight(0xffe8d6, 2.2);
        dirLight.position.set(10, 18, 12);
        dirLight.castShadow = true;
        dirLight.shadow.mapSize.set(2048, 2048);
        dirLight.shadow.camera.near = 2;
        dirLight.shadow.camera.far = 55;
        const d = 16;
        dirLight.shadow.camera.left = -d;
        dirLight.shadow.camera.right = d;
        dirLight.shadow.camera.top = d;
        dirLight.shadow.camera.bottom = -d;
        dirLight.shadow.normalBias = 0.02;
        this.worldGroup.add(dirLight);

        // Subtle magenta/violet rim light from sakura & lightning effects
        const rimLight = new THREE.PointLight(0xc06bff, 2.5, 28);
        rimLight.position.set(2, 5, -6);
        this.worldGroup.add(rimLight);
    }

    /**
     * Positions the camera in a classic 2.5D elevated action angle over the y=0 plane.
     */
    _setup25DCamera(distance = 16.5, pitchDeg = 46) {
        const rad = THREE.MathUtils.degToRad(pitchDeg);
        this._camOffset = new THREE.Vector3(
            0,
            Math.sin(rad) * distance,
            Math.cos(rad) * distance
        );
        this.camera.position.copy(this._camOffset);
        this.camera.lookAt(0, 0.8, 0);
    }

    /**
     * Creates a cel-shaded material paired with a bold inverted-hull ink outline mesh.
     */
    createInkMesh(geometry, colorHex, outlineThickness = 0.032, outlineHex = 0x09080c, options = {}) {
        const group = new THREE.Group();

        const mat = new THREE.MeshToonMaterial({
            color: new THREE.Color(colorHex),
            gradientMap: this._gradientMap,
            emissive: options.emissive ? new THREE.Color(options.emissive) : new THREE.Color(0x000000),
            emissiveIntensity: options.emissiveIntensity ?? 0,
            side: options.side ?? THREE.FrontSide
        });

        const mainMesh = new THREE.Mesh(geometry, mat);
        mainMesh.castShadow = options.castShadow ?? true;
        mainMesh.receiveShadow = options.receiveShadow ?? true;
        group.add(mainMesh);

        if (outlineThickness > 0) {
            const outlineMat = new THREE.MeshBasicMaterial({
                color: new THREE.Color(outlineHex),
                side: THREE.BackSide
            });
            const outlineMesh = new THREE.Mesh(geometry, outlineMat);
            outlineMesh.scale.setScalar(1 + outlineThickness);
            group.add(outlineMesh);
        }

        return group;
    }

    /**
     * Generates a procedural cracked stone courtyard texture with battle scorch/scuff rings.
     */
    createStoneCourtyardTexture(size = 1024) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#5a4d58';
        ctx.fillRect(0, 0, size, size);

        // Stone slab grid with organic jitter
        const tiles = 12;
        const step = size / tiles;
        let seed = 9001;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };

        for (let gx = 0; gx < tiles; gx++) {
            for (let gy = 0; gy < tiles; gy++) {
                const shade = Math.floor(74 + rand() * 32);
                const tintR = shade + 12;
                const tintG = shade - 4;
                const tintB = shade + 8;
                ctx.fillStyle = `rgb(${tintR},${tintG},${tintB})`;
                ctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);

                // Ink mortar lines & cracks
                ctx.strokeStyle = '#1b151e';
                ctx.lineWidth = 2.5;
                ctx.strokeRect(gx * step + 1, gy * step + 1, step - 2, step - 2);

                if (rand() > 0.45) {
                    ctx.beginPath();
                    let cx = gx * step + rand() * step;
                    let cy = gy * step + rand() * step;
                    ctx.moveTo(cx, cy);
                    for (let k = 0; k < 4; k++) {
                        cx += (rand() - 0.5) * 28;
                        cy += (rand() - 0.5) * 28;
                        ctx.lineTo(cx, cy);
                    }
                    ctx.stroke();
                }
            }
        }

        // Center battle scorch & circular slash marks
        const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 20, size * 0.5, size * 0.5, size * 0.35);
        grad.addColorStop(0, 'rgba(20, 14, 24, 0.45)');
        grad.addColorStop(1, 'rgba(20, 14, 24, 0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    /**
     * Builds the 2.5D arena floor, dojo pavilion + banner, red railing, stone lanterns, and sakura trees.
     */
    buildArenaEnvironment(options = {}) {
        const {
            arenaRadius = 11.5,
            sakuraCount = 10,
            petalCount = 450
        } = options;

        // 1. Stone courtyard floor
        const stoneTex = this.createStoneCourtyardTexture(1024);
        const floorGeo = new THREE.CylinderGeometry(arenaRadius + 3.5, arenaRadius + 4.0, 0.4, 48);
        const floorMat = new THREE.MeshStandardMaterial({
            map: stoneTex,
            roughness: 0.85,
            metalness: 0.05
        });
        const floor = new THREE.Mesh(floorGeo, floorMat);
        floor.position.y = -0.2;
        floor.receiveShadow = true;
        this.worldGroup.add(floor);

        // 2. Red wooden border railing segments
        const railMat = new THREE.MeshToonMaterial({ color: 0x9e1b24, gradientMap: this._gradientMap });
        const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 1.25, 8);
        const barGeo = new THREE.BoxGeometry(2.1, 0.12, 0.12);
        const railSegments = 16;

        for (let i = 0; i < railSegments; i++) {
            const angle = (i / railSegments) * Math.PI * 2;
            const x = Math.cos(angle) * (arenaRadius + 0.6);
            const z = Math.sin(angle) * (arenaRadius + 0.6);

            // Leave north/south openings if desired, keep dramatic perimeter
            const post = this.createInkMesh(postGeo, 0x9e1b24, 0.04);
            post.position.set(x, 0.62, z);
            this.worldGroup.add(post);

            const nextAngle = ((i + 1) / railSegments) * Math.PI * 2;
            const nx = Math.cos(nextAngle) * (arenaRadius + 0.6);
            const nz = Math.sin(nextAngle) * (arenaRadius + 0.6);
            const midX = (x + nx) * 0.5;
            const midZ = (z + nz) * 0.5;
            const yaw = Math.atan2(nx - x, nz - z);

            const topBar = this.createInkMesh(barGeo, 0xb5222c, 0.03);
            topBar.position.set(midX, 1.05, midZ);
            topBar.rotation.y = -yaw;
            this.worldGroup.add(topBar);
        }

        // 3. Traditional Dojo / Pavilion & Red Banner on Left Flank
        const dojoGroup = new THREE.Group();
        dojoGroup.position.set(-10.2, 0, -4.5);
        dojoGroup.rotation.y = 0.45;

        const wall = this.createInkMesh(new THREE.BoxGeometry(4.6, 3.4, 3.2), 0x3b2c26, 0.025);
        wall.position.y = 1.7;
        dojoGroup.add(wall);

        const roof = this.createInkMesh(new THREE.ConeGeometry(4.2, 1.8, 4), 0x1d1b24, 0.025);
        roof.position.y = 4.2;
        roof.rotation.y = Math.PI * 0.25;
        dojoGroup.add(roof);

        // Red hanging banner
        const banner = this.createInkMesh(new THREE.BoxGeometry(0.12, 2.2, 1.05), 0xb81822, 0.03);
        banner.position.set(2.45, 1.8, 0.8);
        dojoGroup.add(banner);
        this.worldGroup.add(dojoGroup);

        // 4. Glowing Stone Lanterns (Toro)
        const lanternCoords = [
            [-6.5, -7.5],
            [6.8, -7.2],
            [-7.2, 6.5],
            [7.2, 6.2]
        ];
        for (const [lx, lz] of lanternCoords) {
            const lantern = new THREE.Group();
            lantern.position.set(lx, 0, lz);

            const ped = this.createInkMesh(new THREE.CylinderGeometry(0.26, 0.36, 1.2, 6), 0x6c6875, 0.035);
            ped.position.y = 0.6;
            lantern.add(ped);

            const glowBox = new THREE.Mesh(
                new THREE.BoxGeometry(0.42, 0.42, 0.42),
                new THREE.MeshBasicMaterial({ color: 0xffcf70 })
            );
            glowBox.position.y = 1.4;
            lantern.add(glowBox);

            const cap = this.createInkMesh(new THREE.ConeGeometry(0.55, 0.42, 6), 0x565261, 0.035);
            cap.position.y = 1.8;
            lantern.add(cap);

            this.worldGroup.add(lantern);
        }

        // 5. Sakura Trees around the perimeter
        const trunkMat = new THREE.MeshToonMaterial({ color: 0x382421, gradientMap: this._gradientMap });
        const blossomMat = new THREE.MeshToonMaterial({ color: 0xf48fb1, gradientMap: this._gradientMap });
        const blossomLightMat = new THREE.MeshToonMaterial({ color: 0xffc1d6, gradientMap: this._gradientMap });

        for (let i = 0; i < sakuraCount; i++) {
            const angle = (i / sakuraCount) * Math.PI * 2 + 0.25;
            const dist = arenaRadius + 2.2 + (i % 2) * 1.6;
            const tx = Math.cos(angle) * dist;
            const tz = Math.sin(angle) * dist;

            const tree = new THREE.Group();
            tree.position.set(tx, 0, tz);

            const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.42, 4.2, 7), trunkMat);
            trunk.position.y = 2.1;
            trunk.castShadow = true;
            tree.add(trunk);

            const canopyOffsets = [
                [0, 4.6, 0, 1.9],
                [-1.1, 4.1, 0.7, 1.4],
                [1.1, 4.3, -0.6, 1.5],
                [0.2, 5.3, 0.4, 1.35]
            ];
            canopyOffsets.forEach(([ox, oy, oz, r], idx) => {
                const puff = new THREE.Mesh(
                    new THREE.IcosahedronGeometry(r, 1),
                    idx % 2 === 0 ? blossomMat : blossomLightMat
                );
                puff.position.set(ox, oy, oz);
                puff.castShadow = true;
                tree.add(puff);
            });

            this.worldGroup.add(tree);
        }

        // 6. Drifting Sakura Petals
        const petalGeo = new THREE.BufferGeometry();
        const petalPositions = new Float32Array(petalCount * 3);
        for (let i = 0; i < petalCount; i++) {
            petalPositions[i * 3] = (Math.random() - 0.5) * (arenaRadius * 2.4);
            petalPositions[i * 3 + 1] = Math.random() * 8.5 + 0.3;
            petalPositions[i * 3 + 2] = (Math.random() - 0.5) * (arenaRadius * 2.4);
        }
        petalGeo.setAttribute('position', new THREE.BufferAttribute(petalPositions, 3));
        const petalMat = new THREE.PointsMaterial({
            color: 0xffb3cc,
            size: 0.16,
            transparent: true,
            opacity: 0.9
        });
        this.petals = new THREE.Points(petalGeo, petalMat);
        this.worldGroup.add(this.petals);
    }

    /**
     * Spawns an anime-styled 3D character (hero, straw-hat enemy, or boss) with katanas & HP bar.
     */
    spawnCharacter(options = {}) {
        const {
            role = 'enemy', // 'hero' | 'enemy' | 'boss'
            position = [0, 0, 0],
            coatColor = 0x1a1c24,
            accentColor = 0xd91e2a,
            hairColor = 0x111217,
            hasStrawHat = false,
            scale = 1.0,
            maxHp = 100
        } = options;

        const root = new THREE.Group();
        root.position.set(position[0], 0, position[2]);
        root.scale.setScalar(scale);

        const bodyGroup = new THREE.Group();
        root.add(bodyGroup);

        // Torso / Haori coat
        const torso = this.createInkMesh(new THREE.CylinderGeometry(0.28, 0.36, 0.85, 10), coatColor, 0.045);
        torso.position.y = 1.05;
        bodyGroup.add(torso);

        // Sash / Accent belt & scarf
        const sash = this.createInkMesh(new THREE.CylinderGeometry(0.32, 0.34, 0.22, 10), accentColor, 0.04);
        sash.position.y = 0.82;
        bodyGroup.add(sash);

        // Head
        const head = this.createInkMesh(new THREE.SphereGeometry(0.25, 14, 12), 0xf3c6a5, 0.045);
        head.position.y = 1.72;
        bodyGroup.add(head);

        // Spiky anime hair or conical ronin hat
        if (hasStrawHat) {
            const hat = this.createInkMesh(new THREE.ConeGeometry(0.68, 0.36, 16), 0xd8be8a, 0.04);
            hat.position.y = 1.98;
            bodyGroup.add(hat);
        } else {
            const hairCap = this.createInkMesh(new THREE.SphereGeometry(0.275, 12, 10), hairColor, 0.045);
            hairCap.position.set(0, 1.78, -0.02);
            bodyGroup.add(hairCap);

            for (let i = 0; i < 7; i++) {
                const a = (i / 7) * Math.PI * 2;
                const spike = this.createInkMesh(new THREE.ConeGeometry(0.08, 0.28, 5), hairColor, 0.04);
                spike.position.set(Math.cos(a) * 0.22, 1.85 + (i % 2) * 0.08, Math.sin(a) * 0.22);
                spike.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
                bodyGroup.add(spike);
            }
        }

        // Legs
        const legGeo = new THREE.CylinderGeometry(0.11, 0.09, 0.68, 8);
        const leftLeg = this.createInkMesh(legGeo, 0x16171f, 0.045);
        leftLeg.position.set(-0.14, 0.34, 0);
        const rightLeg = this.createInkMesh(legGeo, 0x16171f, 0.045);
        rightLeg.position.set(0.14, 0.34, 0);
        bodyGroup.add(leftLeg, rightLeg);

        // Katana / Weapon
        const blade = this.createInkMesh(new THREE.BoxGeometry(0.035, 0.04, 1.15), 0xeef6ff, 0.04);
        blade.position.set(0.36, 1.15, 0.42);
        blade.rotation.x = 0.35;
        bodyGroup.add(blade);

        // World-space HP bar above non-hero combatants
        let hpFill = null;
        let hpGroup = null;
        if (role !== 'hero') {
            hpGroup = new THREE.Group();
            hpGroup.position.y = 2.42;
            const bg = new THREE.Mesh(
                new THREE.PlaneGeometry(0.95, 0.11),
                new THREE.MeshBasicMaterial({ color: 0x141418, side: THREE.DoubleSide })
            );
            hpFill = new THREE.Mesh(
                new THREE.PlaneGeometry(0.91, 0.075),
                new THREE.MeshBasicMaterial({ color: role === 'boss' ? 0xb833ff : 0xe53935, side: THREE.DoubleSide })
            );
            hpFill.position.z = 0.01;
            hpGroup.add(bg, hpFill);
            root.add(hpGroup);
        }

        this.worldGroup.add(root);

        const entity = {
            role,
            root,
            bodyGroup,
            leftLeg,
            rightLeg,
            blade,
            hpFill,
            hpGroup,
            hp: maxHp,
            maxHp,
            attackCooldown: 0.6 + Math.random() * 0.8,
            animPhase: Math.random() * Math.PI * 2
        };

        this.entities.push(entity);
        if (role === 'hero') this.hero = entity;
        else this.enemies.push(entity);

        return entity;
    }

    /**
     * Spawns a sweeping crimson & white 3D blade slash arc + ink/spark burst.
     */
    spawnCrimsonSlashVFX(position = [0, 1.1, 0], radius = 3.2, arcAngle = Math.PI * 1.45, rotationY = 0) {
        const group = new THREE.Group();
        group.position.set(...position);
        group.rotation.y = rotationY;

        // Outer fiery crimson slash arc
        const outerGeo = new THREE.RingGeometry(radius * 0.55, radius, 48, 1, 0, arcAngle);
        outerGeo.rotateX(-Math.PI * 0.5);
        const outerMat = new THREE.MeshBasicMaterial({
            color: 0xe11d2a,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.92
        });
        const outerArc = new THREE.Mesh(outerGeo, outerMat);
        outerArc.position.y = 0.12;
        group.add(outerArc);

        // Inner white-hot blade crescent
        const innerGeo = new THREE.RingGeometry(radius * 0.76, radius * 0.96, 48, 1, 0.15, arcAngle * 0.85);
        innerGeo.rotateX(-Math.PI * 0.5);
        const innerMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.98
        });
        const innerArc = new THREE.Mesh(innerGeo, innerMat);
        innerArc.position.y = 0.16;
        group.add(innerArc);

        this.worldGroup.add(group);
        this.effects.push({
            group,
            life: 0.36,
            maxLife: 0.36,
            type: 'slash',
            outerMat,
            innerMat
        });

        this.triggerImpact(0.035, 0.24);
        return group;
    }

    /**
     * Spawns a purple lightning pillar + expanding shockwave ring (for Thunder Dash / Boss aura).
     */
    spawnPurpleLightningVFX(position = [0, 0, 0], radius = 2.6) {
        const group = new THREE.Group();
        group.position.set(...position);

        // Vertical lightning pillar
        const pillarGeo = new THREE.CylinderGeometry(0.18, 0.42, 12, 16, 1, true);
        const pillarMat = new THREE.MeshBasicMaterial({
            color: 0xb547ff,
            transparent: true,
            opacity: 0.85,
            side: THREE.DoubleSide
        });
        const pillar = new THREE.Mesh(pillarGeo, pillarMat);
        pillar.position.y = 6;
        group.add(pillar);

        // Expanding ground shockwave ring
        const ringGeo = new THREE.RingGeometry(radius * 0.72, radius, 48);
        ringGeo.rotateX(-Math.PI * 0.5);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0xd88cff,
            transparent: true,
            opacity: 0.95,
            side: THREE.DoubleSide
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = 0.08;
        group.add(ring);

        this.worldGroup.add(group);
        this.effects.push({
            group,
            life: 0.55,
            maxLife: 0.55,
            type: 'lightning',
            pillar,
            ring,
            pillarMat,
            ringMat
        });

        this.triggerImpact(0.04, 0.32);
        return group;
    }

    /**
     * Spawns crimson/ink hit splatter particles + floating damage number (e.g. 320, 312, 298).
     */
    spawnHitSplatterAndDamage(position = [0, 1.2, 0], damage = 312, colorHex = 0xc91420) {
        // 1. Splatter bursts
        const count = 22;
        const geo = new THREE.BufferGeometry();
        const positions = new Float32Array
