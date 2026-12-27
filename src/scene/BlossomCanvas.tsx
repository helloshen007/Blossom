import { useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { BlossomBackdrop } from './BlossomBackdrop';
import { BlossomCameraRig } from './BlossomCameraRig';
import { BlossomEffects } from './BlossomEffects';
import { LotusReliquary } from './LotusReliquary';

export function BlossomCanvas() {
  const [webglError, setWebglError] = useState<string | null>(null);

  if (webglError) {
    return (
      <div className="webgl-fallback" role="alert">
        <p className="webgl-fallback-title">需要 WebGL 2 硬件图形支持</p>
        <p className="webgl-fallback-desc">{webglError}</p>
      </div>
    );
  }

  return (
    <div className="canvas-stage" aria-label="十八瓣机械冰晶莲华三维深空舞台">
      <Canvas
        dpr={[1, 1.5]}
        camera={{ fov: 38, near: 0.1, far: 1600, position: [1.82, 3.04, 7.38] }}
        gl={{
          antialias: false,
          alpha: false,
          stencil: false,
          depth: true,
          powerPreference: 'high-performance',
        }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.12;
          gl.outputColorSpace = THREE.SRGBColorSpace;

          const dom = gl.domElement;
          dom.setAttribute('role', 'img');
          dom.setAttribute(
            'aria-label',
            '十八瓣机械冰晶莲华圣柜：含渐开线行星齿轮、三丝杠、十八组液压杆、三轴万向节全息圣核与四千二百颗旋度花粉',
          );

          dom.addEventListener('webglcontextlost', (ev) => {
            ev.preventDefault();
            setWebglError('图形上下文已中断，请刷新页面或检查浏览器硬件加速设置。');
          });
          dom.addEventListener('webglcontextrestored', () => {
            window.location.reload();
          });
        }}
      >
        <color attach="background" args={['#050913']} />
        <BlossomBackdrop />
        <LotusReliquary />
        <BlossomCameraRig />
        <BlossomEffects />
      </Canvas>
    </div>
  );
}
