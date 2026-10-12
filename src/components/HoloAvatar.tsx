import { Canvas, useFrame } from '@react-three/fiber'
import { Float, Points, PointMaterial } from '@react-three/drei'
import { useRef } from 'react'
import type { Mesh } from 'three'
import styles from './HoloAvatar.module.css'
import type { PersonaTheme } from '../types'

interface HoloAvatarProps {
  name: string
  syncRate: number
  avatarUrl?: string
  theme: PersonaTheme
}

const themeColors: Record<PersonaTheme, string> = {
  cyberpunk: '#c5f467',
  fantasy: '#d5a7ff',
  horror: '#ff7474',
}

function SignalCore({ color, syncRate }: { color: string; syncRate: number }) {
  const coreRef = useRef<Mesh>(null)
  const wireRef = useRef<Mesh>(null)

  useFrame(({ clock }) => {
    const time = clock.getElapsedTime()
    if (coreRef.current) {
      coreRef.current.rotation.y = time * 0.32
      coreRef.current.rotation.x = Math.sin(time * 0.25) * 0.16
      const pulse = 1 + Math.sin(time * 2.1) * (0.035 + (100 - syncRate) / 2200)
      coreRef.current.scale.setScalar(pulse)
    }
    if (wireRef.current) {
      wireRef.current.rotation.y = -time * 0.19
      wireRef.current.rotation.z = time * 0.12
    }
  })

  return (
    <Float speed={1.05} rotationIntensity={0.1} floatIntensity={0.28}>
      <mesh ref={coreRef}>
        <icosahedronGeometry args={[0.8, 2]} />
        <meshBasicMaterial color={color} wireframe transparent opacity={0.47} />
      </mesh>
      <mesh ref={wireRef}>
        <icosahedronGeometry args={[0.58, 1]} />
        <meshBasicMaterial color={color} wireframe transparent opacity={0.78} />
      </mesh>
    </Float>
  )
}

function DustField({ color }: { color: string }) {
  return (
    <Points limit={220} range={1.8}>
      <sphereGeometry args={[1.45, 28, 28]} />
      <PointMaterial color={color} size={0.012} sizeAttenuation transparent opacity={0.52} />
    </Points>
  )
}

export function HoloAvatar({ name, syncRate, avatarUrl, theme }: HoloAvatarProps) {
  const hue = theme === 'fantasy' ? '-22deg' : theme === 'horror' ? '95deg' : '0deg'

  return (
    <div
      className={`${styles.avatarShell} ${syncRate < 55 ? styles.glitch : ''}`}
      style={{ '--sync': syncRate, '--portrait-hue': hue } as React.CSSProperties}
      aria-label={`${name} holographic avatar, ${syncRate}% synchronized`}
      role="img"
    >
      <Canvas camera={{ position: [0, 0, 3.2], fov: 45 }} dpr={[1, 1.5]}>
        <ambientLight intensity={0.5} />
        <SignalCore color={themeColors[theme]} syncRate={syncRate} />
        <DustField color={themeColors[theme]} />
      </Canvas>
      {avatarUrl && <img className={styles.portrait} src={avatarUrl} alt="" />}
      <div className={styles.avatarMeta}>
        <span>HOLO / {String(syncRate).padStart(2, '0')}%</span>
        <span>FIG. 01 — {name.slice(0, 12)}</span>
      </div>
    </div>
  )
}
