class RasenganEffect {
    constructor(scene) {
        this.scene = scene;
        this.clock = 0;
        this.PARTICLE_COUNT = 1000;
        this._build();
    }

    _makeSprite(innerColor, outerColor, size = 128) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d');
        const g = ctx.createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
        g.addColorStop(0,   innerColor);
        g.addColorStop(0.4, outerColor);
        g.addColorStop(1,   'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        return new THREE.CanvasTexture(c);
    }

    _makeGlow(color1, color2, size) {
        const mat = new THREE.SpriteMaterial({
            map: this._makeSprite(color1, color2, 256),
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });
        const sprite = new THREE.Sprite(mat);
        this.scene.add(sprite);
        return { sprite, mat };
    }

    _build() {
        // ── Sphere surface particles ──────────────────────────
        // these wrap around the sphere surface like energy bands
        const geo = new THREE.BufferGeometry();
        this.positions = new Float32Array(this.PARTICLE_COUNT * 3);
        this.particleData = [];

        for (let i = 0; i < this.PARTICLE_COUNT; i++) {
            // distribute evenly on sphere using fibonacci sphere
            const goldenAngle = Math.PI * (3 - Math.sqrt(5));
            const theta = goldenAngle * i;
            const y = 1 - (i / (this.PARTICLE_COUNT - 1)) * 2;
            const radius = Math.sqrt(1 - y * y);
            const baseR = 145 + Math.random() * 10;
            this.particleData.push({
                theta,
                baseY: y,
                baseRadius: radius,
                r: baseR,
                speed: (0.008 + Math.random() * 0.015) * (Math.random() < 0.5 ? 1 : -1),
                wobbleOffset: Math.random() * Math.PI * 2,
                wobbleSpeed: 0.02 + Math.random() * 0.03,
                layer: i % 3
            });
            this.positions[i*3] = this.positions[i*3+1] = this.positions[i*3+2] = 0;
        }

        geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
        this.particleMat = new THREE.PointsMaterial({
            size: 2.5,
            map: this._makeSprite('rgba(200,240,255,1)', 'rgba(80,160,255,0.4)'),
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            sizeAttenuation: false
        });
        this.particles = new THREE.Points(geo, this.particleMat);
        this.geo = geo;
        this.scene.add(this.particles);

        // ── Energy band strands ───────────────────────────────
        // thin lines wrapping around the sphere surface
        this.strands = [];
        const NUM_STRANDS = 24;
        for (let s = 0; s < NUM_STRANDS; s++) {
            const pts = [];
            const STEPS = 60;
            const tiltAngle = (Math.PI / NUM_STRANDS) * s;
            for (let t = 0; t <= STEPS; t++) {
                const angle = (t / STEPS) * Math.PI * 2;
                pts.push(new THREE.Vector3(
                    Math.cos(angle) * 150,
                    Math.sin(angle) * 150 * Math.cos(tiltAngle),
                    Math.sin(angle) * 150 * Math.sin(tiltAngle)
                ));
            }
            const strandGeo = new THREE.BufferGeometry().setFromPoints(pts);
            const strandMat = new THREE.LineBasicMaterial({
                color: 0x44aaff,
                transparent: true,
                opacity: 0,
                blending: THREE.AdditiveBlending,
                depthWrite: false
            });
            const line = new THREE.Line(strandGeo, strandMat);
            this.scene.add(line);
            this.strands.push({ line, mat: strandMat, tiltAngle, rotSpeed: (0.01 + Math.random() * 0.02) * (s % 2 === 0 ? 1 : -1) });
        }

        // ── Core glows — deep blue center ─────────────────────
        this.hotCore  = this._makeGlow('rgba(255,255,255,1)',  'rgba(180,230,255,0.9)', 128);
        this.blueCore = this._makeGlow('rgba(40,120,255,0.9)', 'rgba(20,80,220,0.6)',   128);
        this.midGlow  = this._makeGlow('rgba(10,60,200,0.6)',  'rgba(5,30,150,0.2)',    128);
        this.outerGlow = this._makeGlow('rgba(0,30,120,0.3)', 'rgba(0,10,60,0)',        128);

    }

    update(handX, handY, snap) {
        this.clock++;

        if (snap < 0.01) {
            this.particleMat.opacity = 0;
            this.hotCore.mat.opacity = 0;
            this.blueCore.mat.opacity = 0;
            this.midGlow.mat.opacity = 0;
            this.outerGlow.mat.opacity = 0;
            this.strands.forEach(s => s.mat.opacity = 0);
            return;
        }

        // rotate all strand lines around center
        this.strands.forEach(s => {
            s.line.position.set(handX, handY, 0);
            s.line.rotation.y += s.rotSpeed;
            s.mat.opacity = 0.25 * snap;
        });

        // update sphere particles — spin around surface
        const pos = this.geo.attributes.position.array;
        for (let i = 0; i < this.PARTICLE_COUNT; i++) {
            const d = this.particleData[i];
            d.theta += d.speed;
            const wobble = 1 + 0.06 * Math.sin(this.clock * d.wobbleSpeed + d.wobbleOffset);
            const r = d.r * wobble * snap;
            pos[i*3]   = handX + d.baseRadius * Math.cos(d.theta) * r;
            pos[i*3+1] = handY + d.baseY * r * 0.85;
            pos[i*3+2] = d.baseRadius * Math.sin(d.theta) * r * 0.5;
        }
        this.geo.attributes.position.needsUpdate = true;
        this.particleMat.opacity = 0.7 * snap;

        // pulse the core
        const pulse = 0.9 + 0.1 * Math.sin(this.clock * 0.12);

        this.hotCore.sprite.position.set(handX, handY, 3);
        this.hotCore.mat.opacity = snap * pulse;
        this.hotCore.sprite.scale.set(300 * snap, 300 * snap, 1);

        this.blueCore.sprite.position.set(handX, handY, 2);
        this.blueCore.mat.opacity = snap * 0.9 * pulse;
        this.blueCore.sprite.scale.set(420 * snap, 420 * snap, 1);

        this.midGlow.sprite.position.set(handX, handY, 1);
        this.midGlow.mat.opacity = snap * 0.4;
        this.midGlow.sprite.scale.set(480 * snap, 480 * snap, 1);

        this.outerGlow.sprite.position.set(handX, handY, 0);
        this.outerGlow.mat.opacity = snap * 0.2;
        this.outerGlow.sprite.scale.set(560 * snap, 560 * snap, 1);

    }

    dispose() {
        [this.particles, this.hotCore.sprite, this.blueCore.sprite,
         this.midGlow.sprite, this.outerGlow.sprite
        ].forEach(o => this.scene.remove(o));
        this.strands.forEach(s => this.scene.remove(s.line));
    }
}