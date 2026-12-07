import type { HelpTopic } from './topics'

/** Documentation in English. Same ids, order and sections as es.ts (checked by a test). */
export const HELP_EN: HelpTopic[] = [
  {
    id: 'getting-started',
    section: 'start',
    title: 'Getting started',
    body: `ForMax is an all-in-one 2D and 3D studio: you model, sculpt, texture, animate and export without switching programs, and you can generate models with AI on your own computer.

### Your first model in a minute
1. In **Modeling**, add a cube from the side bar or the **Add** menu.
2. Move, rotate or scale it with the gizmo (**G**, **R**, **S**) or with the **Transform** fields in the options panel.
3. Save the project with **Ctrl+S**. Projects are \`.formax\` files with everything inside: meshes, textures, animation and settings.

### Generate a model with AI
1. Go to **AI generation**.
2. Pick a model. The first time, the app downloads and installs it on its own, with no servers or terminals to open.
3. Type a description or load an image and press **Generate model**. The viewport shows the real progress.

### If you can't find something
- **Ctrl+Shift+P** opens the command palette: type what you are looking for ("extrude", "export glb"…) and press Enter.
- **Ctrl+Z** undoes any step, including those made by AI and agents.
- The **assistant** (**Ctrl+Shift+A**) suggests what to do based on your scene.`,
  },
  {
    id: 'interface',
    section: 'start',
    title: 'The interface',
    body: `### Areas of the window
- **Title bar**: menus, command search and buttons to show or hide panels.
- **Activity bar** (left): one icon per workspace, the library and the settings.
- **Side bar**: tools of the active workspace; in Modeling, also the scene hierarchy.
- **3D viewport** (center): your scene. In 2D Design it is replaced by the canvas.
- **Options panel** (right): properties of the object and of the active tool.
- **Status bar** (bottom): scene statistics, background tasks, AI status and notifications.

### Panels and layout
- **Ctrl+B** shows or hides the side bar, **Ctrl+Alt+B** the options panel and **Ctrl+J** the bottom panel (timeline).
- Drag the separators to resize; sizes are remembered between sessions.
- **Window › Reset layout** goes back to the initial arrangement.

### Background tasks
Heavy operations (AI, remeshing, baking, renders) go to a queue. You can keep working meanwhile, follow their progress in the status bar and cancel them from there.`,
  },
  {
    id: 'viewport',
    section: 'start',
    title: 'Navigating the viewport',
    body: `### Mouse
- **Orbit**: drag with the left button over an empty area.
- **Pan**: drag with the right button.
- **Zoom**: mouse wheel or drag with the middle button.
- **Select**: click an object; **Shift+click** adds it to or removes it from the selection.
- **Box select**: **Ctrl+drag**. It goes through whatever is in front, like X-ray mode.

### Views
- **F** frames the selection.
- Numeric keypad: **1** front, **3** right, **7** top (with **Ctrl**, the opposite one) and **5** toggles perspective and orthographic.
- The axes in the top-right corner also change the view with a click.

### Display modes
In the viewport bar you choose solid, lit, texture, normals, wireframe only, point cloud or UV checker. **Alt+Z** turns on X-ray, which makes surfaces translucent without changing the mode.

### If the viewport feels slow
While a local AI model is generating, the viewport draws at most 30 FPS to leave the GPU to the model. This is expected and full speed returns when it finishes.`,
  },
  {
    id: 'ws-ai',
    section: 'workspaces',
    workspace: 'ai',
    title: 'AI Generation',
    body: `Create 3D models from text, from an image or from several views of the same object.

### How to use it
1. Pick the shape model in the options panel. Local ones run on your computer; cloud ones need an API key.
2. Choose the input: **From text**, **From image** or **Multi-view**, depending on what the model supports.
3. Press **Generate model**. The button shows the stage, the real percentage and the elapsed time, and the viewport shows the intermediate geometry when the model provides it.

### Tips
- **Presets** (Fast, Balanced, Quality) change steps and resolution together.
- Turn on **Generate texture** to get a painted model, or texture it later with **AI › Texture the selection with AI**.
- With a **project style** every model shares the same look and height; **Several models (one per line)** generates a batch and lines it up.
- Every generated model keeps its description and reference image, and is added to the library (**History**).

While an AI task is running, the other AI buttons wait: the GPU can only handle one at a time.`,
  },
  {
    id: 'ws-modeling',
    section: 'workspaces',
    workspace: 'modeling',
    title: 'Modeling',
    body: `### Objects
- Add primitives (cube, sphere, cylinder, cone, torus, plane) from the side bar or the **Add** menu.
- Tools: **W** select, **G** move, **R** rotate, **S** scale. With several objects selected, the gizmo transforms all of them.
- The **hierarchy** lets you rename, hide, group and drag to change the parent.
- **Shift+D** duplicates, **Delete** or **X** deletes.

### Edit mode (Tab)
- **1**, **2** and **3** switch between vertices, edges and faces.
- **E** extrudes, **I** insets a face, **Ctrl+R** makes a loop cut, **Ctrl+B** bevels and **K** cuts with the knife: between the selected vertices, or, with fewer than two selected, along a line you draw (click points, Enter or double-click cuts, Esc cancels).
- Every edit is one undo step.

### Booleans and modifiers
- **Boolean**: the active object is A and the rest B (union, difference, intersection). With closed solids the result is exact.
- Non-destructive **modifiers**: mirror and subdivision. They update live and can be applied to the mesh whenever you want.
- **Clean up**: smooth or flat shading and merge vertices by distance.`,
  },
  {
    id: 'ws-sculpt',
    section: 'workspaces',
    workspace: 'sculpt',
    title: 'Sculpt',
    body: `Select a mesh and enter **Sculpt** to shape it like clay.

### Brushes
Draw, Clay, Smooth, Flatten, Pinch, Inflate, Grab, Mask, Paint color, Scrape, Fill, Clay buildup, Crease, Carve, Polish and Paint groups.
- Hold **Shift** to smooth and **Ctrl** to invert the brush.
- Size, strength, X/Y/Z symmetry and alphas (stamps) are in the options panel. Tablet pressure works.

### Masks and groups
- The **Mask** brush protects areas; **Invert** and **Clear** are in the side bar.
- **Polygroups** separate parts (by creases or by pieces) and can limit each stroke to its group.

### Topology
- **Dynamic detail**: when you release each stroke, the touched area is subdivided down to the chosen detail size.
- **Subdivide** multiplies the triangles by four and **Remesh** rebuilds the mesh with voxels (UVs are lost).

While sculpting, **Ctrl+Z** undoes strokes; when you leave, all the work becomes a single history step.`,
  },
  {
    id: 'ws-design-2d',
    section: 'workspaces',
    workspace: 'design-2d',
    title: '2D Design',
    body: `An image editor with layers to draw textures, sprites and graphic assets.

### Canvases and tools
- Create a new canvas (size and background in the options panel) or import an image.
- Tools: pressure-sensitive brush, eraser, fill with tolerance, rectangle, ellipse, line, text, eyedropper and crop.
- Layers with opacity, blend mode and order. **Ctrl+Z** undoes strokes.

### Export and reuse
- **Export image** as PNG, JPEG or WebP, with scaling (whole-number enlargements keep pixel art sharp).
- **Sprite sheet**: packs the layers or the canvases into a grid and saves the PNG with its JSON (TexturePacker format, for Phaser, PixiJS or Godot).
- **Use as texture** applies the canvas to the selected object.

### Note
The canvas covers the 3D viewport. If you add something 3D from here (library, import, Add menu), the app goes back by itself to the last 3D workspace you used so you can see it.`,
  },
  {
    id: 'ws-retopology',
    section: 'workspaces',
    workspace: 'retopology',
    title: 'Retopology',
    body: `Turns dense or messy meshes (scans, sculpts, AI models) into clean ones.

### Automatic
- **Quad remesh**: uses Instant Meshes, downloaded the first time after asking you. You choose the face count, quads only and X symmetry. It creates a copy next to the original.
- **Voxel remesh**: a closed, uniform mesh, useful before sculpting or printing.
- **Reduce polygons** and **LOD**: keeps the percentage you set, with UVs and borders. LODs are exported in glTF.
- **Surface from points**: turns a point cloud into a closed mesh.
- **Compare**: with the original and the optimized mesh selected, measures the deviation and paints it in colors.

### Manual
Select the reference mesh and build on top of it:
- **Draw quads**: four clicks on the surface (**Shift** on the third makes a triangle).
- **Quad strip**: drag a border edge.
- **Move vertex**, **Relax** and **Snap to surface**, with optional X symmetry.`,
  },
  {
    id: 'ws-uv-textures',
    section: 'workspaces',
    workspace: 'uv-textures',
    title: 'UV & Textures',
    body: `The UV editor appears next to the viewport in this workspace.

### Unwrap
- **Smart unwrap**: splits islands by angle and packs them.
- **By seams**: mark seams with the **Mark seam** tool (click an edge; **Shift+click** marks the shortest path; **Ctrl+click** clears) and unwrap. Each piece is flattened without distortion and with the same texel density.
- **Project from view**: UVs as the camera sees the model.

### Edit islands
Select islands in the UV editor (**Shift** adds), move them (**Ctrl** snaps to the grid), rotate, flip, scale or pack them all. Selected islands are also highlighted in the 3D viewport.

### Bake maps
**Bake maps** transfers the detail of a dense mesh to a simplified one with UVs: normals and ambient occlusion. Select the detailed mesh and then the simplified one (active). The result goes straight to its material.

**Export UV template** saves a PNG with the edges to paint outside the app.`,
  },
  {
    id: 'ws-paint-materials',
    section: 'workspaces',
    workspace: 'paint-materials',
    title: 'Paint & Materials',
    body: `### Material
In **Material** you edit the base color, metallic, roughness and emission of the active object, and load or remove its maps (albedo, normal, roughness, metallic, AO, emission). If the material is shared, the app warns you and makes a copy before changing it.

### Paint on the model
With a mesh that has UVs selected, paint directly in the viewport:
- Tools: brush, eraser, fill and eyedropper. **Ctrl** erases and **Alt** orbits without painting.
- Channels: color, roughness, metallic and emission. Resolution from 1024 to 4096 px.
- **Layers** with opacity, blending and a mask (the brush hides, the eraser reveals).

### Material library
**Save to library** stores the material with its textures. From the library, **Apply to selection** copies it to the selected objects.

### AI textures
**AI texture** paints the model from a reference image or a description, with a local model or with Meshy or Tripo in the cloud.`,
  },
  {
    id: 'ws-rigging',
    section: 'workspaces',
    workspace: 'rigging',
    title: 'Rigging',
    body: `### Skeletons
- **Auto rig**: humanoid (with optional fingers) or quadruped, fitted to the measurements of the selected mesh.
- Bone names compatible with Blender, Mixamo/Unity or Unreal, chosen in the options panel.
- **Add bone** creates a child at the tip of the selected one and **Symmetrize bones** copies the .L side to .R.

### Skin and weights
- **Bind mesh** computes automatic weights and the mesh starts following the bones.
- **Paint weights**: heat map of the selected bone (blue 0, red 1). **Ctrl** removes weight and **Shift+click** picks the dominant bone under the cursor.
- **Back to rest pose** undoes the pose without losing the weights.

### Posing
- **Pose** rotates bones with the gizmo.
- **Inverse kinematics**: drag the hand or the foot and the chain (2 bones by default) bends to follow it.

The skeleton, weights and animations are exported in GLB/glTF for Unity, Unreal or Godot.`,
  },
  {
    id: 'ws-animation',
    section: 'workspaces',
    workspace: 'animation',
    title: 'Animation',
    body: `The timeline appears in the bottom panel.

### Keyframes
- The diamond in the timeline inserts or deletes the selected object's key at the current frame (position, rotation and scale).
- Drag keys to move them. With **Auto Keying** on, every change creates its key.
- Interpolation per key: bézier, linear or constant, with ease in and out.

### Curve editor
The **Curves** view shows each component as a curve: drag a key vertically to change its value and choose its interpolation.

### Clips
Several clips per scene (walk, jump…). Each clip is exported as one animation in glTF/GLB.

### AI animation and motion capture
- **AI animation**: with a humanoid skeleton, describe the motion ("walk fast for 4 seconds", "wave") or pick it from the list.
- **Import motion capture**: BVH, FBX or glTF (for example Mixamo clips), as a new skeleton or retargeted to the selected one.`,
  },
  {
    id: 'ws-render',
    section: 'workspaces',
    workspace: 'render',
    title: 'Render',
    body: `### Lights, cameras and environment
- Add point, sun or spot lights or a three-point lighting setup, and cameras from the current view.
- **Environment**: procedural studio or your own HDRI (.hdr, .exr or a JPEG/PNG panorama), with intensity and rotation. It is stored inside the project.

### Final render
- **Engine**: rasterized (fast) or **path tracing** (soft shadows, bounced light, reflections and refraction).
- Resolution, exposure, samples per pixel and background (environment, color or transparent).
- It uses the selected camera, the first one in the scene or the current view.

### Outputs
- **Render image** saves a PNG.
- **Render 360° turntable** records a WebM video of a full turn; with path tracing each frame accumulates its samples.

Renders go to the task queue: you can keep working and cancel them from the status bar.`,
  },
  {
    id: 'ws-print-3d',
    section: 'workspaces',
    workspace: 'print-3d',
    title: '3D Print',
    body: `### Checks
- **Closed mesh (manifold)**: holes, open or non-manifold edges, flipped faces, loose pieces and volume.
- **Wall thickness**: areas thinner than the minimum you set.
- **Overhangs**: faces that will need supports, by angle.

### Repair and prepare
- **Automatic repair**: removes degenerate and duplicate faces, orients the faces and closes small holes.
- **Make solid** closes every hole.
- **Scale to size**: sets the size in millimetres and rests the part on the bed.
- **Hollow** leaves a shell of the given thickness to save material.

### Export
Use the 3D printing profile in **Export**: 3MF or STL, in millimetres with Z up.`,
  },
  {
    id: 'ws-export',
    section: 'workspaces',
    workspace: 'export',
    title: 'Export',
    body: `Exports the selection or, with nothing selected, the whole scene (**Ctrl+E**).

### Formats
GLB and glTF (with textures, skeleton, animations and LODs), OBJ (with quads), STL, PLY and 3MF.

### Profiles
Each profile sets units, axes and content for its destination:
- **Unity**, **Unreal Engine** and **Godot**.
- **Web** (lightweight GLB).
- **3D printing** (3MF in millimetres).

The format buttons in the panel export straight to that format.

### Import
**Ctrl+I** imports GLB, glTF, OBJ, STL, PLY and FBX (also .xyz, .pts and .csv point clouds). Every imported model is also kept in the library. If the scale looks unrealistic, the app offers to rescale it.`,
  },
  {
    id: 'ai-models',
    section: 'ai',
    title: 'Local and cloud AI models',
    body: `### Local
Managed in **AI › Manage models**. The app downloads, installs and runs each model on your computer (everything stays in the ForMax data folder) and checks first whether your hardware can handle it.
- **ForMax Shape Medium, Pro and Max**: build the model from an image or a text. Medium needs the least graphics card; Max, the most.
- **ForMax Paint Pro and Max**: paint a model that already exists. Max produces PBR materials.

Read each model's license before installing it: the manager shows it. For example, the license of ForMax Shape Medium and Paint Pro (built on Hunyuan3D-2) excludes its use in the European Union. **Help › About** says which model each one is built on.

### Cloud
**Tripo**, **Meshy** and **Rodin** generate or texture on their servers. They need your API key, set in the same dialog and stored encrypted with the system keychain. They use your account's credits.

### Performance
- Only one model uses the GPU at a time: when one starts, the app stops the idle ones to free video memory.
- The first generation takes longer because it loads the model; the next ones are faster.
- If something fails, the error explains why (memory, key, credits…).`,
  },
  {
    id: 'assistant-agents',
    section: 'ai',
    title: 'Assistant and agents',
    body: `### Assistant (Ctrl+Shift+A)
Suggests actions based on your scene (heavy mesh, no UVs, no texture, unsaved…) and understands requests in natural language. It works offline: it uses a small local language model downloaded in the background and, until then, rules. It never runs anything without your click.

### External agents
If you have **Claude Code**, **Codex CLI** or **Copilot CLI** installed, pick it in the assistant panel: the agent edits the scene with ForMax's tools (add objects, edit meshes, lights, renders, generate and texture with AI…).
- **Proposal mode**: when it finishes, the app asks whether to keep or discard the changes.
- A whole agent session is a single undo step.

### Art director
**AI › Art director** asks an agent to review the selected model from six views, diagnose problems and, if you allow it, run correction rounds (re-texture, improve the description…).`,
  },
  {
    id: 'files-library',
    section: 'more',
    title: 'Projects, files and library',
    body: `### Projects
- **Ctrl+N** new, **Ctrl+O** open, **Ctrl+S** save, **Ctrl+Shift+S** save as. **File › Open recent** lists the latest ones.
- If you close with unsaved changes, the app asks first.
- **File › Versions…**: every save leaves a snapshot (up to 20 per project) you can restore.

### Library (Ctrl+Shift+L)
- Keeps reusable models, materials and styles with their thumbnail, organized in collections with an icon and a color.
- **Double-click** inserts the model into the scene; on a material, it applies it to the selection.
- From the context menu: duplicate, rename, export or delete.
- Imported and AI-generated models are added automatically.

### Where your data lives
Everything is stored on your computer, in the ForMax data folder (**Settings › Data**): library, versions, AI models and logs.`,
  },
  {
    id: 'plugins',
    section: 'more',
    title: 'Plugins',
    body: `Plugins add commands to ForMax, for example to generate or modify meshes.

### Install
- **Settings › Plugins › Catalog**: install, update or uninstall published plugins.
- Or copy the plugin's folder into the plugins folder (**Open folder** in Settings › Plugins) and press **Reload**.

### Security
- Each plugin runs isolated, with no access to the network or your files, and only with the permissions it declares.
- Signed plugins show who signed them; one modified after signing is not loaded.
- A plugin that takes longer than 60 seconds is stopped.

### Use
Their commands appear in the palette (**Ctrl+Shift+P**) and every run is one undo step. You can turn them off one by one or all at once in Settings.`,
  },
  {
    id: 'settings-help',
    section: 'more',
    title: 'Settings and troubleshooting',
    body: `### Settings (Ctrl+,)
Language, light or dark theme, accent color, viewport defaults, sculpt memory, AI and agents, worker threads, plugins and keyboard shortcuts. Everything is searchable.

### Shortcuts
**Help › Keyboard shortcuts** shows the shortcuts in use. To change them, **Settings › Shortcuts**: click a shortcut and press the new combination.

### If something goes wrong
- **Ctrl+Z** undoes almost everything, including what AI, agents and plugins do.
- Long tasks can be cancelled from the status bar.
- **Help › Activity log** shows what the app does at every moment (commands, tasks, AI, agents, errors), live and from previous sessions. It stays on your computer, without keys or tokens.
- If an AI model fails, **AI › Manage models** lets you repair or reinstall it. Logs are in the data folder, under \`ai/logs\`.
- To report a bug or suggest a feature, **Help › Report a Bug…** or **Help › Suggest a Feature…**: fill in a form and GitHub opens with the issue already written (it can include the app version and your computer's details). You need a GitHub account and the issue is public.

### Updates
**Help › Check for updates** looks for a new version. ForMax never connects on its own unless you turn on "Check at startup".`,
  },
]
