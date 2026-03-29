// ─── LightningStrike adapted for global THREE ─────────────────
class LightningStrike extends THREE.BufferGeometry {
    constructor(rayParameters = {}) {
        super();
        this.isLightningStrike = true;
        this.type = 'LightningStrike';
        this.init(LightningStrike.copyParameters(rayParameters, rayParameters));
        this.createMesh();
    }

    static createRandomGenerator() {
        const numSeeds = 2053;
        const seeds = [];
        for (let i = 0; i < numSeeds; i++) seeds.push(Math.random());
        return {
            currentSeed: 0,
            random() {
                const value = seeds[this.currentSeed];
                this.currentSeed = (this.currentSeed + 1) % numSeeds;
                return value;
            },
            getSeed() { return this.currentSeed / numSeeds; },
            setSeed(seed) { this.currentSeed = Math.floor(seed * numSeeds) % numSeeds; }
        };
    }

    static copyParameters(dest = {}, source = {}) {
        const vecCopy = v => source === dest ? v : v.clone();
        dest.sourceOffset = source.sourceOffset !== undefined ? vecCopy(source.sourceOffset) : new THREE.Vector3(0, 100, 0);
        dest.destOffset   = source.destOffset   !== undefined ? vecCopy(source.destOffset)   : new THREE.Vector3(0, 0, 0);
        dest.timeScale    = source.timeScale    !== undefined ? source.timeScale    : 1;
        dest.roughness    = source.roughness    !== undefined ? source.roughness    : 0.9;
        dest.straightness = source.straightness !== undefined ? source.straightness : 0.7;
        dest.up0 = source.up0 !== undefined ? vecCopy(source.up0) : new THREE.Vector3(0, 0, 1);
        dest.up1 = source.up1 !== undefined ? vecCopy(source.up1) : new THREE.Vector3(0, 0, 1);
        dest.radius0 = source.radius0 !== undefined ? source.radius0 : 1;
        dest.radius1 = source.radius1 !== undefined ? source.radius1 : 1;
        dest.radius0Factor = source.radius0Factor !== undefined ? source.radius0Factor : 0.5;
        dest.radius1Factor = source.radius1Factor !== undefined ? source.radius1Factor : 0.2;
        dest.minRadius = source.minRadius !== undefined ? source.minRadius : 0.2;
        dest.isEternal = source.isEternal !== undefined ? source.isEternal : (source.birthTime === undefined || source.deathTime === undefined);
        dest.birthTime = source.birthTime;
        dest.deathTime = source.deathTime;
        dest.propagationTimeFactor = source.propagationTimeFactor !== undefined ? source.propagationTimeFactor : 0.1;
        dest.vanishingTimeFactor   = source.vanishingTimeFactor   !== undefined ? source.vanishingTimeFactor   : 0.9;
        dest.subrayPeriod    = source.subrayPeriod    !== undefined ? source.subrayPeriod    : 4;
        dest.subrayDutyCycle = source.subrayDutyCycle !== undefined ? source.subrayDutyCycle : 0.6;
        dest.maxIterations       = source.maxIterations       !== undefined ? source.maxIterations       : 9;
        dest.isStatic            = source.isStatic            !== undefined ? source.isStatic            : false;
        dest.ramification        = source.ramification        !== undefined ? source.ramification        : 5;
        dest.maxSubrayRecursion  = source.maxSubrayRecursion  !== undefined ? source.maxSubrayRecursion  : 3;
        dest.recursionProbability = source.recursionProbability !== undefined ? source.recursionProbability : 0.6;
        dest.generateUVs         = source.generateUVs         !== undefined ? source.generateUVs         : false;
        dest.randomGenerator = source.randomGenerator;
        dest.noiseSeed = source.noiseSeed;
        dest.onDecideSubrayCreation = source.onDecideSubrayCreation;
        dest.onSubrayCreation = source.onSubrayCreation;
        return dest;
    }

    update(time) {
        if (this.isStatic) return;
        if (this.rayParameters.isEternal || (this.rayParameters.birthTime <= time && time <= this.rayParameters.deathTime)) {
            this.updateMesh(time);
            this.visible = true;
        } else {
            this.visible = false;
        }
    }

    init(rayParameters) {
        this.rayParameters = rayParameters;
        this.maxIterations = Math.floor(rayParameters.maxIterations !== undefined ? rayParameters.maxIterations : 9);
        this.isStatic = rayParameters.isStatic !== undefined ? rayParameters.isStatic : false;
        this.ramification = Math.floor(rayParameters.ramification !== undefined ? rayParameters.ramification : 5);
        this.maxSubrayRecursion = Math.floor(rayParameters.maxSubrayRecursion !== undefined ? rayParameters.maxSubrayRecursion : 3);
        this.recursionProbability = rayParameters.recursionProbability !== undefined ? rayParameters.recursionProbability : 0.6;
        this.generateUVs = rayParameters.generateUVs !== undefined ? rayParameters.generateUVs : false;

        if (rayParameters.randomGenerator !== undefined) {
            this.randomGenerator = rayParameters.randomGenerator;
            this.seedGenerator = rayParameters.randomGenerator;
            if (rayParameters.noiseSeed !== undefined) this.seedGenerator.setSeed(rayParameters.noiseSeed);
        } else {
            this.randomGenerator = LightningStrike.createRandomGenerator();
            this.seedGenerator = Math;
        }

        if (rayParameters.onDecideSubrayCreation !== undefined) {
            this.onDecideSubrayCreation = rayParameters.onDecideSubrayCreation;
        } else {
            this.createDefaultSubrayCreationCallbacks();
            if (rayParameters.onSubrayCreation !== undefined) this.onSubrayCreation = rayParameters.onSubrayCreation;
        }

        this.maxSubrays = Math.ceil(1 + Math.pow(this.ramification, Math.max(0, this.maxSubrayRecursion - 1)));
        this.maxRaySegments = 2 * (1 << this.maxIterations);
        this.subrays = [];
        for (let i = 0; i < this.maxSubrays; i++) this.subrays.push(this.createSubray());
        this.raySegments = [];
        for (let i = 0; i < this.maxRaySegments; i++) this.raySegments.push(this.createSegment());

        this.time = 0;
        this.currentSegmentCallback = null;
        this.numSubrays = 0;
        this.currentSubray = null;
        this.currentSegmentIndex = 0;
        this.isInitialSegment = false;
        this.subrayProbability = 0;
        this.currentVertex = 0;
        this.currentIndex = 0;
        this.currentCoordinate = 0;
        this.vertices = null;
        this.indices = null;
        this.positionAttribute = null;

        // Simple noise using Math.random (no SimplexNoise dependency)
        this.noiseScale = 1;

        this.forwards   = new THREE.Vector3();
        this.forwardsFill = new THREE.Vector3();
        this.side       = new THREE.Vector3();
        this.down       = new THREE.Vector3();
        this.middlePos  = new THREE.Vector3();
        this.middleLinPos = new THREE.Vector3();
        this.newPos     = new THREE.Vector3();
        this.vPos       = new THREE.Vector3();
        this.cross1     = new THREE.Vector3();
    }

    createMesh() {
        const maxDrawableSegmentsPerSubRay = 1 << this.maxIterations;
        const maxVerts   = 3 * (maxDrawableSegmentsPerSubRay + 1) * this.maxSubrays;
        const maxIndices = 18 * maxDrawableSegmentsPerSubRay * this.maxSubrays;
        this.vertices = new Float32Array(maxVerts * 3);
        this.indices  = new Uint32Array(maxIndices);
        this.fillMesh(0);
        this.setIndex(new THREE.Uint32BufferAttribute(this.indices, 1));
        this.positionAttribute = new THREE.Float32BufferAttribute(this.vertices, 3);
        this.setAttribute('position', this.positionAttribute);
        if (!this.isStatic) {
            this.index.usage = THREE.DynamicDrawUsage;
            this.positionAttribute.usage = THREE.DynamicDrawUsage;
        }
        this.vertices = this.positionAttribute.array;
        this.indices  = this.index.array;
    }

    updateMesh(time) {
        this.fillMesh(time);
        this.drawRange.count = this.currentIndex;
        this.index.needsUpdate = true;
        this.positionAttribute.needsUpdate = true;
    }

    fillMesh(time) {
        const scope = this;
        this.currentVertex = 0;
        this.currentIndex  = 0;
        this.currentCoordinate = 0;
        this.fractalRay(time, function(segment) {
            const subray = scope.currentSubray;
            if (time < subray.birthTime) return;
            if (scope.rayParameters.isEternal && scope.currentSubray.recursion === 0) {
                scope.createPrism(segment);
                scope.onDecideSubrayCreation(segment, scope);
            } else if (time < subray.endPropagationTime) {
                if (scope.timeFraction >= segment.fraction0 * subray.propagationTimeFactor) {
                    scope.createPrism(segment);
                    scope.onDecideSubrayCreation(segment, scope);
                }
            } else if (time < subray.beginVanishingTime) {
                scope.createPrism(segment);
                scope.onDecideSubrayCreation(segment, scope);
            } else {
                if (scope.timeFraction <= subray.vanishingTimeFactor + segment.fraction1 * (1 - subray.vanishingTimeFactor)) {
                    scope.createPrism(segment);
                }
                scope.onDecideSubrayCreation(segment, scope);
            }
        });
    }

    addNewSubray() { return this.subrays[this.numSubrays++]; }

    initSubray(subray, rp) {
        subray.pos0.copy(rp.sourceOffset);
        subray.pos1.copy(rp.destOffset);
        subray.up0.copy(rp.up0);
        subray.up1.copy(rp.up1);
        subray.radius0 = rp.radius0;
        subray.radius1 = rp.radius1;
        subray.birthTime = rp.birthTime;
        subray.deathTime = rp.deathTime;
        subray.timeScale = rp.timeScale;
        subray.roughness = rp.roughness;
        subray.straightness = rp.straightness;
        subray.propagationTimeFactor = rp.propagationTimeFactor;
        subray.vanishingTimeFactor   = rp.vanishingTimeFactor;
        subray.maxIterations = this.maxIterations;
        subray.seed = rp.noiseSeed !== undefined ? rp.noiseSeed : 0;
        subray.recursion = 0;
    }

    fractalRay(time, segmentCallback) {
        this.time = time;
        this.currentSegmentCallback = segmentCallback;
        this.numSubrays = 0;
        this.initSubray(this.addNewSubray(), this.rayParameters);
        for (let subrayIndex = 0; subrayIndex < this.numSubrays; subrayIndex++) {
            const subray = this.subrays[subrayIndex];
            this.currentSubray = subray;
            this.randomGenerator.setSeed(subray.seed);
            subray.endPropagationTime  = THREE.MathUtils.lerp(subray.birthTime, subray.deathTime, subray.propagationTimeFactor);
            subray.beginVanishingTime  = THREE.MathUtils.lerp(subray.deathTime, subray.birthTime, 1 - subray.vanishingTimeFactor);
            const r = this.randomGenerator.random.bind(this.randomGenerator);
            subray.linPos0.set(r(), r(), r()).multiplyScalar(1000);
            subray.linPos1.set(r(), r(), r()).multiplyScalar(1000);
            this.timeFraction = (time - subray.birthTime) / (subray.deathTime - subray.birthTime);
            this.currentSegmentIndex = 0;
            this.isInitialSegment = true;
            const segment = this.getNewSegment();
            segment.iteration = 0;
            segment.pos0.copy(subray.pos0);
            segment.pos1.copy(subray.pos1);
            segment.linPos0.copy(subray.linPos0);
            segment.linPos1.copy(subray.linPos1);
            segment.up0.copy(subray.up0);
            segment.up1.copy(subray.up1);
            segment.radius0 = subray.radius0;
            segment.radius1 = subray.radius1;
            segment.fraction0 = 0;
            segment.fraction1 = 1;
            segment.positionVariationFactor = 1 - subray.straightness;
            this.subrayProbability = this.ramification * Math.pow(this.recursionProbability, subray.recursion) / (1 << subray.maxIterations);
            this.fractalRayRecursive(segment);
        }
        this.currentSegmentCallback = null;
        this.currentSubray = null;
    }

    fractalRayRecursive(segment) {
        if (segment.iteration >= this.currentSubray.maxIterations) {
            this.currentSegmentCallback(segment);
            return;
        }
        this.forwards.subVectors(segment.pos1, segment.pos0);
        let lForwards = this.forwards.length();
        if (lForwards < 0.000001) { this.forwards.set(0, 0, 0.01); lForwards = this.forwards.length(); }

        const middleRadius   = (segment.radius0 + segment.radius1) * 0.5;
        const middleFraction = (segment.fraction0 + segment.fraction1) * 0.5;

        this.middlePos.lerpVectors(segment.pos0, segment.pos1, 0.5);
        this.middleLinPos.lerpVectors(segment.linPos0, segment.linPos1, 0.5);

        // Simple noise replacement (no SimplexNoise dependency)
        const r = this.randomGenerator.random.bind(this.randomGenerator);
        this.newPos.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
        this.newPos.multiplyScalar(segment.positionVariationFactor * lForwards);
        this.newPos.add(this.middlePos);

        const seg1 = this.getNewSegment();
        seg1.pos0.copy(segment.pos0); seg1.pos1.copy(this.newPos);
        seg1.linPos0.copy(segment.linPos0); seg1.linPos1.copy(this.middleLinPos);
        seg1.up0.copy(segment.up0); seg1.up1.copy(segment.up1);
        seg1.radius0 = segment.radius0; seg1.radius1 = middleRadius;
        seg1.fraction0 = segment.fraction0; seg1.fraction1 = middleFraction;
        seg1.positionVariationFactor = segment.positionVariationFactor * this.currentSubray.roughness;
        seg1.iteration = segment.iteration + 1;

        const seg2 = this.getNewSegment();
        seg2.pos0.copy(this.newPos); seg2.pos1.copy(segment.pos1);
        seg2.linPos0.copy(this.middleLinPos); seg2.linPos1.copy(segment.linPos1);
        this.cross1.crossVectors(segment.up0, this.forwards.normalize());
        seg2.up0.crossVectors(this.forwards, this.cross1).normalize();
        seg2.up1.copy(segment.up1);
        seg2.radius0 = middleRadius; seg2.radius1 = segment.radius1;
        seg2.fraction0 = middleFraction; seg2.fraction1 = segment.fraction1;
        seg2.positionVariationFactor = segment.positionVariationFactor * this.currentSubray.roughness;
        seg2.iteration = segment.iteration + 1;

        this.fractalRayRecursive(seg1);
        this.fractalRayRecursive(seg2);
    }

    createPrism(segment) {
        this.forwardsFill.subVectors(segment.pos1, segment.pos0).normalize();
        if (this.isInitialSegment) {
            this.createTriangleVertices(segment.pos0, segment.up0, this.forwardsFill, segment.radius0);
            this.isInitialSegment = false;
        }
        this.createTriangleVertices(segment.pos1, segment.up0, this.forwardsFill, segment.radius1);
        this.createPrismFaces();
    }

    createTriangleVertices(pos, up, forwards, radius) {
        const COS30 = Math.cos(30 * Math.PI / 180);
        const SIN30 = Math.sin(30 * Math.PI / 180);
        this.side.crossVectors(up, forwards).multiplyScalar(radius * COS30);
        this.down.copy(up).multiplyScalar(-radius * SIN30);
        const p = this.vPos; const v = this.vertices;
        p.copy(pos).sub(this.side).add(this.down);
        v[this.currentCoordinate++] = p.x; v[this.currentCoordinate++] = p.y; v[this.currentCoordinate++] = p.z;
        p.copy(pos).add(this.side).add(this.down);
        v[this.currentCoordinate++] = p.x; v[this.currentCoordinate++] = p.y; v[this.currentCoordinate++] = p.z;
        p.copy(up).multiplyScalar(radius).add(pos);
        v[this.currentCoordinate++] = p.x; v[this.currentCoordinate++] = p.y; v[this.currentCoordinate++] = p.z;
        this.currentVertex += 3;
    }

    createPrismFaces() {
        const idx = this.indices;
        const v = this.currentVertex - 6;
        idx[this.currentIndex++] = v+1; idx[this.currentIndex++] = v+2; idx[this.currentIndex++] = v+5;
        idx[this.currentIndex++] = v+1; idx[this.currentIndex++] = v+5; idx[this.currentIndex++] = v+4;
        idx[this.currentIndex++] = v+0; idx[this.currentIndex++] = v+1; idx[this.currentIndex++] = v+4;
        idx[this.currentIndex++] = v+0; idx[this.currentIndex++] = v+4; idx[this.currentIndex++] = v+3;
        idx[this.currentIndex++] = v+2; idx[this.currentIndex++] = v+0; idx[this.currentIndex++] = v+3;
        idx[this.currentIndex++] = v+2; idx[this.currentIndex++] = v+3; idx[this.currentIndex++] = v+5;
    }

    createDefaultSubrayCreationCallbacks() {
        const random1 = this.randomGenerator.random.bind(this.randomGenerator);
        const vec1 = new THREE.Vector3(), vec2 = new THREE.Vector3();
        const vec3 = new THREE.Vector3(), vec4 = new THREE.Vector3();

        this.onDecideSubrayCreation = (segment, ls) => {
            const subray = ls.currentSubray;
            const period = ls.rayParameters.subrayPeriod;
            const dutyCycle = ls.rayParameters.subrayDutyCycle;
            const phase0 = (ls.rayParameters.isEternal && subray.recursion === 0)
                ? -random1() * period
                : THREE.MathUtils.lerp(subray.birthTime, subray.endPropagationTime, segment.fraction0) - random1() * period;
            const phase = ls.time - phase0;
            const currentCycle = Math.floor(phase / period);
            const childSeed = random1() * (currentCycle + 1);
            const isActive = phase % period <= dutyCycle * period;
            const probability = isActive ? ls.subrayProbability : 0;

            if (subray.recursion < ls.maxSubrayRecursion && ls.numSubrays < ls.maxSubrays && random1() < probability) {
                const child = ls.addNewSubray();
                const parentSeed = ls.randomGenerator.getSeed();
                child.seed = childSeed;
                ls.randomGenerator.setSeed(childSeed);
                child.recursion = subray.recursion + 1;
                child.maxIterations = Math.max(1, subray.maxIterations - 1);
                child.linPos0.set(random1(), random1(), random1()).multiplyScalar(1000);
                child.linPos1.set(random1(), random1(), random1()).multiplyScalar(1000);
                child.up0.copy(subray.up0); child.up1.copy(subray.up1);
                child.radius0 = segment.radius0 * ls.rayParameters.radius0Factor;
                child.radius1 = Math.min(ls.rayParameters.minRadius, segment.radius1 * ls.rayParameters.radius1Factor);
                child.birthTime = phase0 + currentCycle * period;
                child.deathTime = child.birthTime + period * dutyCycle;
                if (!ls.rayParameters.isEternal && subray.recursion === 0) {
                    child.birthTime = Math.max(child.birthTime, subray.birthTime);
                    child.deathTime = Math.min(child.deathTime, subray.deathTime);
                }
                child.timeScale = subray.timeScale * 2;
                child.roughness = subray.roughness;
                child.straightness = subray.straightness;
                child.propagationTimeFactor = subray.propagationTimeFactor;
                child.vanishingTimeFactor = subray.vanishingTimeFactor;
                ls.onSubrayCreation(segment, subray, child, ls);
                ls.randomGenerator.setSeed(parentSeed);
            }
        };

        this.onSubrayCreation = (segment, parentSubray, childSubray, ls) => {
            childSubray.pos0.copy(segment.pos0);
            vec1.subVectors(parentSubray.pos1, parentSubray.pos0);
            vec2.copy(vec1).normalize();
            vec1.multiplyScalar(segment.fraction0 + (1 - segment.fraction0) * (random1() * 0.5));
            const length = vec1.length();
            vec3.crossVectors(parentSubray.up0, vec2);
            const angle = 2 * Math.PI * random1();
            vec3.multiplyScalar(Math.cos(angle));
            vec4.copy(parentSubray.up0).multiplyScalar(Math.sin(angle));
            childSubray.pos1.copy(vec3).add(vec4).multiplyScalar(length * 0.6 * (0.2 + random1() * 0.8)).add(vec1).add(parentSubray.pos0);
        };
    }

    createSubray() {
        return {
            seed: 0, maxIterations: 0, recursion: 0,
            pos0: new THREE.Vector3(), pos1: new THREE.Vector3(),
            linPos0: new THREE.Vector3(), linPos1: new THREE.Vector3(),
            up0: new THREE.Vector3(), up1: new THREE.Vector3(),
            radius0: 0, radius1: 0, birthTime: 0, deathTime: 0,
            timeScale: 0, roughness: 0, straightness: 0,
            propagationTimeFactor: 0, vanishingTimeFactor: 0,
            endPropagationTime: 0, beginVanishingTime: 0
        };
    }

    createSegment() {
        return {
            iteration: 0,
            pos0: new THREE.Vector3(), pos1: new THREE.Vector3(),
            linPos0: new THREE.Vector3(), linPos1: new THREE.Vector3(),
            up0: new THREE.Vector3(), up1: new THREE.Vector3(),
            radius0: 0, radius1: 0, fraction0: 0, fraction1: 1,
            positionVariationFactor: 0
        };
    }

    getNewSegment() { return this.raySegments[this.currentSegmentIndex++]; }
}

// ─── ChidoriEffect using LightningStrike ──────────────────────
class ChidoriEffect {
    constructor(scene) {
        this.scene  = scene;
        this.clock  = 0;
        this.bolts  = [];
        this.arcs   = [];
        this.NUM_SHORT = 16;
        this.NUM_LONG  = 14;
        this._build();
    }

    _makeGlowSprite(color1, color2) {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const ctx = c.getContext('2d');
        const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
        g.addColorStop(0,   color1);
        g.addColorStop(0.4, color2);
        g.addColorStop(1,   'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 256, 256);
        const mat = new THREE.SpriteMaterial({
            map: new THREE.CanvasTexture(c),
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });
        const sprite = new THREE.Sprite(mat);
        this.scene.add(sprite);
        return { sprite, mat };
    }

    _makeBolt(isLong) {
        const length = isLong
            ? 400 + Math.random() * 400
            : 40  + Math.random() * 80;

        const angle = Math.random() * Math.PI * 2;
        const src = new THREE.Vector3(0, 0, 0);
        const dst = new THREE.Vector3(
            Math.cos(angle) * length,
            Math.sin(angle) * length,
            0
        );

        const geo = new LightningStrike({
            sourceOffset: src,
            destOffset:   dst,
            radius0: isLong ? 6.0 : 3.0,
            radius1: isLong ? 0.2 : 0.8,
            minRadius: 0.05,
            maxIterations: isLong ? 7 : 5,
            isEternal: true,
            timeScale: 2 + Math.random() * 3,
            roughness: 0.85,
            straightness: 0.65,
            ramification: isLong ? 4 : 3,
            maxSubrayRecursion: 2,
            recursionProbability: 0.5,
            subrayPeriod: 0.5 + Math.random() * 0.5,
            subrayDutyCycle: 0.6
        });

        // both meshes share the SAME geometry — identical path, blue + white layered
        const matBlue = new THREE.MeshBasicMaterial({
            color: 0x00aaff,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide
        });
        const meshBlue = new THREE.Mesh(geo, matBlue);
        this.scene.add(meshBlue);

        const matWhite = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide
        });
        const meshWhite = new THREE.Mesh(geo, matWhite);
        this.scene.add(meshWhite);

        return {
            mesh: meshBlue, geo, mat: matBlue,
            meshWhite, geoWhite: geo, matWhite,
            angle, length, isLong,
            refreshTimer: 0,
            refreshInterval: isLong ? 0.15 + Math.random() * 0.2 : 0.08 + Math.random() * 0.1
        };
    }

    _build() {
        // short bolts
        for (let i = 0; i < this.NUM_SHORT; i++) this.bolts.push(this._makeBolt(false));
        // long arcs
        for (let i = 0; i < this.NUM_LONG;  i++) this.arcs.push(this._makeBolt(true));

        // white hot core — pure white center, stays bright longer before fading
        this.core = this._makeGlowSprite('rgba(255,255,255,1)', 'rgba(220,240,255,1)');
        // blue outer glow
        this.glow = this._makeGlowSprite('rgba(140,210,255,0.7)', 'rgba(40,80,200,0)');
        // tiny blinding hotspot right at center
        this.hotspot = this._makeGlowSprite('rgba(255,255,255,1)', 'rgba(255,255,255,0.9)');
    }

    _refreshBolt(bolt) {
        const angle = Math.random() * Math.PI * 2;
        bolt.angle = angle;
        const dst = new THREE.Vector3(
            Math.cos(angle) * bolt.length,
            Math.sin(angle) * bolt.length,
            0
        );
        bolt.geo.rayParameters.destOffset.copy(dst);
    }

    update(handX, handY, snap) {
        this.clock++;
        const time = this.clock * 0.016;

        if (snap < 0.01) {
            [...this.bolts, ...this.arcs].forEach(b => { b.mat.opacity = 0; b.matWhite.opacity = 0; });
            this.core.mat.opacity = 0;
            this.glow.mat.opacity = 0;
            this.hotspot.mat.opacity = 0;
            return;
        }

        const flicker = 0.75 + 0.25 * Math.random();

        // update short bolts
        this.bolts.forEach((bolt) => {
            bolt.refreshTimer += 0.016;
            if (bolt.refreshTimer > bolt.refreshInterval) {
                bolt.refreshTimer = 0;
                this._refreshBolt(bolt);
            }
            bolt.geo.update(time);
            bolt.mesh.position.set(handX, handY, 0);
            bolt.meshWhite.position.set(handX, handY, 0);
            const o = snap * flicker * (0.7 + Math.random() * 0.3);
            bolt.mat.opacity      = o;
            bolt.matWhite.opacity = o * 0.6;
        });

        // update long arcs
        this.arcs.forEach((arc) => {
            arc.refreshTimer += 0.016;
            if (arc.refreshTimer > arc.refreshInterval) {
                arc.refreshTimer = 0;
                this._refreshBolt(arc);
            }
            arc.geo.update(time);
            arc.mesh.position.set(handX, handY, 0);
            arc.meshWhite.position.set(handX, handY, 0);
            const o = snap * (0.3 + Math.random() * 0.3) * flicker;
            arc.mat.opacity      = o;
            arc.matWhite.opacity = o * 0.6;
        });

        // core glow
        const pulse = 0.9 + 0.1 * Math.sin(this.clock * 0.3);
        this.core.sprite.position.set(handX, handY, 2);
        this.core.mat.opacity = snap * pulse * flicker;
        this.core.sprite.scale.set(450 * snap, 450 * snap, 1);

        this.glow.sprite.position.set(handX, handY, 1);
        this.glow.mat.opacity = snap * 0.6;
        this.glow.sprite.scale.set(750 * snap, 750 * snap, 1);

        this.hotspot.sprite.position.set(handX, handY, 3);
        this.hotspot.mat.opacity = snap * pulse * flicker;
        this.hotspot.sprite.scale.set(100 * snap, 100 * snap, 1);
    }

    dispose() {
        [...this.bolts, ...this.arcs].forEach(b => { this.scene.remove(b.mesh); this.scene.remove(b.meshWhite); });
        this.scene.remove(this.core.sprite);
        this.scene.remove(this.glow.sprite);
        this.scene.remove(this.hotspot.sprite);
    }
}