class FireballEffect {
    constructor(scene) {
        this.scene = scene;
        this.clock = 0;
        this.PARTICLE_COUNT = 3500;
        this._build();
    }

    _build() {
        const geo = new THREE.BufferGeometry();
        const positions  = new Float32Array(this.PARTICLE_COUNT * 3);
        const lifetimes  = new Float32Array(this.PARTICLE_COUNT);
        const velocities = new Float32Array(this.PARTICLE_COUNT * 3);
        const randoms    = new Float32Array(this.PARTICLE_COUNT);

        this.particleData = [];

        for (let i = 0; i < this.PARTICLE_COUNT; i++) {
            this.particleData.push(this._initParticle());
            positions[i*3] = positions[i*3+1] = positions[i*3+2] = 0;
            lifetimes[i] = Math.random(); // stagger start
            randoms[i] = Math.random();
        }

        geo.setAttribute('position',  new THREE.BufferAttribute(positions,  3));
        geo.setAttribute('aLifetime', new THREE.BufferAttribute(lifetimes,  1));
        geo.setAttribute('aVelocity', new THREE.BufferAttribute(velocities, 3));
        geo.setAttribute('aRandom',   new THREE.BufferAttribute(randoms,    1));

        this.geo = geo;
        this.posAttr      = geo.attributes.position;
        this.lifetimeAttr = geo.attributes.aLifetime;

        // custom shader — colors particle white→yellow→orange→red by lifetime
        this.mat = new THREE.ShaderMaterial({
            uniforms: {
                uTime:      { value: 0 },
                uIntensity: { value: 0 }
            },
            vertexShader: `
                attribute float aLifetime;
                attribute float aRandom;
                varying float vLife;
                varying float vRandom;
                void main() {
                    vLife   = aLifetime;
                    vRandom = aRandom;
                    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
                    gl_PointSize = mix(20.0, 4.0, aLifetime) * (300.0 / -mvPos.z);
                    gl_Position  = projectionMatrix * mvPos;
                }
            `,
            fragmentShader: `
                varying float vLife;
                varying float vRandom;
                uniform float uIntensity;
                void main() {
                    // circular particle shape
                    vec2 uv = gl_PointCoord - 0.5;
                    float dist = length(uv);
                    if (dist > 0.5) discard;

                    // soft edge
                    float alpha = 1.0 - smoothstep(0.2, 0.5, dist);

                    // color by age: 0=white-yellow, 0.4=orange, 0.7=red, 1=transparent
                    vec3 col;
                    if (vLife < 0.3) {
                        col = mix(vec3(1.0, 0.85, 0.3), vec3(1.0, 0.6, 0.05), vLife / 0.3);
                    } else if (vLife < 0.6) {
                        col = mix(vec3(1.0, 0.7, 0.1), vec3(1.0, 0.2, 0.0), (vLife - 0.3) / 0.3);
                    } else {
                        col = mix(vec3(1.0, 0.2, 0.0), vec3(0.3, 0.0, 0.0), (vLife - 0.6) / 0.4);
                    }

                    // fade by age
                    float ageFade = 1.0 - smoothstep(0.5, 1.0, vLife);
                    float finalAlpha = alpha * ageFade * uIntensity;

                    gl_FragColor = vec4(col, finalAlpha);
                }
            `,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending
        });

        this.points = new THREE.Points(geo, this.mat);
        this.scene.add(this.points);

        const makeFireSprite = (stops, size) => {
            const c = document.createElement('canvas');
            c.width = c.height = size;
            const ctx = c.getContext('2d');
            const g = ctx.createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
            stops.forEach(([t, col]) => g.addColorStop(t, col));
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, size, size);
            const mat = new THREE.SpriteMaterial({
                map: new THREE.CanvasTexture(c),
                transparent: true, opacity: 0,
                blending: THREE.AdditiveBlending, depthWrite: false
            });
            const sprite = new THREE.Sprite(mat);
            this.scene.add(sprite);
            return { sprite, mat };
        };

        // subtle white-yellow hotspot at center
        this.hotspot = makeFireSprite([
            [0,   'rgba(255,240,180,0.9)'],
            [0.4, 'rgba(255,200,80,0.5)'],
            [1,   'rgba(0,0,0,0)']
        ], 128);

        // orange-yellow core — smooth falloff, no harsh band
        this.coreGlow = makeFireSprite([
            [0,   'rgba(255,230,160,1)'],
            [0.3, 'rgba(255,160,30,0.95)'],
            [0.55,'rgba(255,90,10,0.6)'],
            [0.75,'rgba(200,40,0,0.25)'],
            [1,   'rgba(0,0,0,0)']
        ], 256);

        // wide soft outer heat haze
        this.outerGlow = makeFireSprite([
            [0,   'rgba(255,100,10,0.35)'],
            [0.4, 'rgba(180,30,0,0.15)'],
            [0.7, 'rgba(100,10,0,0.05)'],
            [1,   'rgba(0,0,0,0)']
        ], 256);

        // keep old refs for dispose compat
        this.coreMat    = this.coreGlow.mat;
        this.coreSprite = this.coreGlow.sprite;
        this.glowMat    = this.outerGlow.mat;
        this.glowSprite = this.outerGlow.sprite;
    }

    _initParticle() {
        const angle = Math.random() * Math.PI * 2;
        const spawnRadius = 10 + Math.random() * 50;
        return {
            // start position offset from palm center
            ox: Math.cos(angle) * spawnRadius,
            oy: (Math.random() - 0.3) * 30,
            oz: Math.sin(angle) * spawnRadius,
            // velocity: strong upward + outward fan
            vx: Math.cos(angle) * (1.5 + Math.random() * 2.5),
            vy: 180 + Math.random() * 220,
            vz: Math.sin(angle) * (1.5 + Math.random() * 2.5),
            // per-frame turbulence
            tx: (Math.random() - 0.5) * 3,
            life: Math.random(),
            maxLife: 0.4 + Math.random() * 0.4,
            speed: 1.0 + Math.random() * 0.8
        };
    }

    update(handX, handY, snap) {
        this.clock++;
        this.mat.uniforms.uTime.value = this.clock * 0.016;
        this.mat.uniforms.uIntensity.value = snap;

        if (snap < 0.01) {
            this.hotspot.mat.opacity = 0;
            this.coreGlow.mat.opacity = 0;
            this.outerGlow.mat.opacity = 0;
            return;
        }

        const pos  = this.posAttr.array;
        const life = this.lifetimeAttr.array;

        for (let i = 0; i < this.PARTICLE_COUNT; i++) {
            const d = this.particleData[i];
            d.life += 0.018 * d.speed;

            if (d.life >= d.maxLife) {
                Object.assign(d, this._initParticle());
                d.life = 0;
            }

            const t = d.life / d.maxLife;

            // accumulate turbulence over time
            d.vx += d.tx * 0.04;

            const dt = d.life;
            pos[i*3]   = handX + d.ox + d.vx * dt;
            pos[i*3+1] = handY + d.oy + d.vy * dt;   // shoots upward from palm
            pos[i*3+2] = d.oz  + d.vz * dt;

            life[i] = t;
        }

        this.posAttr.needsUpdate = true;
        this.lifetimeAttr.needsUpdate = true;

        // flicker
        const flicker = 0.85 + 0.15 * Math.sin(this.clock * 0.3 + Math.random());

        this.hotspot.sprite.position.set(handX, handY, 3);
        this.hotspot.mat.opacity = snap * flicker * 0.8;
        this.hotspot.sprite.scale.set(40 * snap, 40 * snap, 1);

        this.coreGlow.sprite.position.set(handX, handY, 2);
        this.coreGlow.mat.opacity = snap * flicker;
        this.coreGlow.sprite.scale.set(160 * snap, 160 * snap, 1);

        this.outerGlow.sprite.position.set(handX, handY, 1);
        this.outerGlow.mat.opacity = snap * 0.7 * flicker;
        this.outerGlow.sprite.scale.set(320 * snap, 320 * snap, 1);
    }

    dispose() {
        this.scene.remove(this.points);
        this.scene.remove(this.hotspot.sprite);
        this.scene.remove(this.coreGlow.sprite);
        this.scene.remove(this.outerGlow.sprite);
    }
}