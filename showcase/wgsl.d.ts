declare module "*.wgsl" {
  import type { WgslModule } from "@vgpu/wgsl";
  const shader: WgslModule;
  export default shader;
}
