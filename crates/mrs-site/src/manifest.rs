use std::collections::BTreeMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LonLat {
    pub lon: f64,
    pub lat: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Extent {
    pub width_m: f64,
    pub height_m: f64,
    /// Bearing of the table's "up" edge, clockwise from north.
    #[serde(default)]
    pub rotation_deg: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Table {
    pub width_cm: f64,
    pub height_cm: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tile_cm: Option<f64>,
    /// The edge of the projected image where visitors stand. At-a-glance info goes there first,
    /// because for a viewer at the front the model hides what is projected on the far side.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub front: Option<TableSide>,
    /// What the projector's blank space around the model shows, per side (present.md, Ribbon).
    #[serde(default, skip_serializing_if = "Ribbons::is_empty")]
    pub ribbons: Ribbons,
    /// A soft glow in the projector's blank space in the model's own colours (#476, present.md, Ambient glow).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glow: Option<Glow>,
    /// How the projected table opens when it starts and after the controller's Reset: the place
    /// building itself from its streets, buildings and trees (the default, #697), the layers fading
    /// in one after another, or the zoom in from the city around it (#446).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intro: Option<Intro>,
    /// The table's mix (docs/authoring-model.md, Sound): master volume, the opening's music,
    /// quiet when idle, and how far At rest sounds duck while something is open.
    #[serde(default, skip_serializing_if = "TableSound::is_empty")]
    pub sound: TableSound,
    /// How long the opening lasts (#775): short, normal (the default) or long. The music keeps
    /// time with it, so its big moment still lands as the dark lifts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intro_length: Option<IntroLength>,
}

/// The opening's length (present.md, Opening): how long the build lasts.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum IntroLength {
    /// A 3.3 s build: for a table that restarts often.
    Short,
    /// A 5.5 s build, long enough for the music to rise before the reveal.
    #[default]
    Normal,
    /// An 8 s build: for a grand start in front of an audience.
    Long,
}

/// The table's mix (Present › Sound and quality…). Sound plays from the table's speakers; phones stay silent.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TableSound {
    /// Master volume of every layer's sound, 0 to 1. Default 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(range(min = 0.0, max = 1.0))]
    pub volume: Option<f64>,
    /// The music the opening plays (#784): the grand reveal (the default), a startup-style bloom,
    /// or a sunrise of two chords. Its volume is `display.sounds`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intro: Option<IntroSound>,
    /// At rest sounds go silent while the table is idle: since it went home, nobody has opened anything.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub quiet_when_idle: bool,
    /// How loud At rest sounds stay while something is open, 0 to 1. Default 0.25.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(range(min = 0.0, max = 1.0))]
    pub duck: Option<f64>,
}

impl TableSound {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    /// What is wrong with it, in the author's terms.
    pub fn problem(&self) -> Option<String> {
        for (name, value) in [("volume", self.volume), ("duck", self.duck)] {
            if value.is_some_and(|v| !(0.0..=1.0).contains(&v)) {
                return Some(format!("table.sound.{name} is between 0 and 1"));
            }
        }
        None
    }
}

/// The opening's music (present.md, Opening), made live on the table, timed to the build.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum IntroSound {
    /// A low swell and a rising harp run, then the full chord, a soft low boom and falling bells as the dark lifts.
    #[default]
    Reveal,
    /// One warm chord struck at once, mellowing while the place builds, like a computer starting.
    Bloom,
    /// A hushed chord breathes in under the build and opens into the home chord as the dark lifts.
    Sunrise,
}

/// The projected table's opening (present.md, Opening).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Intro {
    /// The place builds itself on a dark table: streets trace in from the middle, then the
    /// buildings and trees, and the layers at rest fade in as the dark lifts (#697). A table
    /// without streets or buildings fades instead.
    #[default]
    Build,
    /// The layers at rest fade in one after another, bottom first, each part of a layer a moment after the one before.
    Fade,
    /// The map starts zoomed out over the city around the table and slowly zooms in (#446).
    Zoom,
}

/// The ambient glow around the model: the colours along the model's edges, or one colour for all of it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Glow {
    #[serde(default = "yes")]
    pub on: bool,
    /// 0 to 1: how bright the glow is at the model's edge.
    #[serde(default = "Glow::default_strength")]
    #[schemars(range(min = 0.0, max = 1.0))]
    pub strength: f64,
    #[serde(default)]
    pub colours: GlowColours,
}

impl Glow {
    pub const fn default_strength() -> f64 {
        0.5
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum GlowColours {
    /// Each edge glows in the colours along it.
    #[default]
    Edges,
    /// The whole margin glows in the model's dominant colour.
    One,
}

/// A side of the projected image.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum TableSide {
    Top,
    Bottom,
    Left,
    Right,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Ribbons {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top: Option<Ribbon>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bottom: Option<Ribbon>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub left: Option<Ribbon>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub right: Option<Ribbon>,
}

impl Ribbons {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    pub fn sides(&self) -> [(&'static str, Option<Ribbon>); 4] {
        [("top", self.top), ("bottom", self.bottom), ("left", self.left), ("right", self.right)]
    }
}

/// One side's ribbon: `"off"`, `"auto"` (use the free band when there is one) or a size.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum Ribbon {
    Mode(RibbonMode),
    Size(RibbonSize),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum RibbonMode {
    Off,
    Auto,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RibbonSize {
    pub cm: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Buildings {
    pub path: String,
    #[serde(default = "default_height_property")]
    pub height_property: String,
    #[serde(default = "default_building_height")]
    pub default_height_m: f64,
    /// Whether the footprints are raised into the top surface. Turn off when a mesh
    /// provides the building shapes and the footprints are only drawn.
    #[serde(default = "yes", skip_serializing_if = "is_true")]
    pub extrude: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Trees {
    pub path: String,
    #[serde(default = "default_height_property")]
    pub height_property: String,
    #[serde(default = "default_tree_height")]
    pub default_height_m: f64,
    #[serde(default = "default_crown_radius")]
    pub crown_radius_m: f64,
}

/// Ground elevation. Either a GeoTIFF (`.tif`, `.tiff`), placed by its own georeference,
/// or raw little-endian f32 elevations covering the extent, row 0 at the top, which
/// need `width` and `height`.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Terrain {
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    /// `EPSG:<code>` of a GeoTIFF that does not name its coordinate system itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crs: Option<String>,
    /// The terrain has the buildings raised in it (a surface model, #344): the ground under each
    /// footprint, and one cell around it, is set back to the ground beside it when baking.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub flatten_buildings: bool,
}

impl Terrain {
    pub fn is_geotiff(&self) -> bool {
        let path = self.path.to_ascii_lowercase();
        path.ends_with(".tif") || path.ends_with(".tiff")
    }
}

/// A 3D model of the site's top surface (ground and buildings), rasterised into the dsm.
/// A mesh has no georeference of its own, so the manifest places it.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Mesh {
    /// An STL (binary or ASCII), OBJ or GLB file.
    pub path: String,
    /// Which of the file's axes points up. CAD and 3D printing use Z, glTF and many modelling tools Y.
    #[serde(default, skip_serializing_if = "Up::is_z")]
    pub up: Up,
    /// Whether the model is a mirror image (its X axis is flipped), as some exports are.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub mirror: bool,
    /// A model in map coordinates (#344): this point of the file, in its own units with the
    /// up axis made Z, is taken as its origin, so the numbers stay small. The anchor is where it lies.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset: Option<[f64; 2]>,
    /// Where the mesh's own origin (0, 0) is, after `offset`.
    pub anchor: LonLat,
    /// Metres per mesh unit.
    #[serde(default = "one")]
    pub unit_m: f64,
    /// Compass bearing of the mesh's +Y axis, clockwise from north. +X is 90 degrees clockwise from +Y.
    #[serde(default)]
    pub bearing_deg: f64,
    /// Elevation of the mesh's z = 0, in the terrain's height datum.
    #[serde(default)]
    pub base_m: f64,
    /// The mesh's ground never matches the terrain exactly. Cells where the mesh is less
    /// than this above the terrain stay ground instead of becoming low obstacles.
    #[serde(default = "one")]
    pub ground_tolerance_m: f64,
}

/// The up axis of a mesh file.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Up {
    #[default]
    Z,
    /// Y up, Z towards the viewer: read as (x, -z, y).
    Y,
}

impl Up {
    fn is_z(&self) -> bool {
        *self == Up::Z
    }
}

impl Mesh {
    /// A vertex of the file in the mesh's own Z-up frame, before scale, turn and anchor:
    /// the up axis made Z, moved by `offset`, then mirrored if asked.
    pub fn orient(&self, v: [f32; 3]) -> [f64; 3] {
        let [x, y, z] = v.map(f64::from);
        let [x, y, z] = match self.up {
            Up::Z => [x, y, z],
            Up::Y => [x, -z, y],
        };
        let [ox, oy] = self.offset.unwrap_or([0.0, 0.0]);
        let (x, y) = (x - ox, y - oy);
        [if self.mirror { -x } else { x }, y, z]
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SceneSpec {
    pub cell_m: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub buildings: Option<Buildings>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub terrain: Option<Terrain>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mesh: Option<Mesh>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trees: Option<Trees>,
    /// Water: a river, a lake, the sea (#343). Cool ground for thermal comfort, and a sink for stormwater.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub water: Option<Water>,
    /// Buildings around the table that only shape the wind (#488): footprints reaching past the
    /// table's edge. Nothing draws them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<WindContext>,
    /// What covers the ground and the soil under it (#624): where stormwater soaks in, runs fast
    /// or drains away. Left out, the site's `roads`, `streets` and `walkways` datasets are read
    /// as OpenStreetMap surfaces; `[]` reads none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub surfaces: Option<Vec<SurfaceSource>>,
}

/// One source of ground surfaces or soils (#624). Exactly one of `data` and `path`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SurfaceSource {
    /// A dataset of the site, by its name in `data` (or `roads`, `trees`… of the scene).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<String>,
    /// Or a file in the site folder: GeoJSON, or a GeoTIFF of class codes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// How to read it. Default `osm`.
    #[serde(default)]
    pub classes: SurfaceClasses,
    /// The property that names the surface or soil, for `kind` (default `kind`) and `soil`
    /// (default: SGU's `jg2_tx`, else the first text property that names a soil).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub property: Option<String>,
    /// How wide a point is on the ground, metres. Default by surface: a drain 1, a rain garden 4, else 3.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size_m: Option<f64>,
    /// `EPSG:<code>` of a GeoTIFF that does not name its coordinate system itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crs: Option<String>,
}

impl SurfaceSource {
    pub fn is_geotiff(path: &str) -> bool {
        let path = path.to_ascii_lowercase();
        path.ends_with(".tif") || path.ends_with(".tiff")
    }
}

/// How a surface source names what is on the ground (#624).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum SurfaceClasses {
    /// OpenStreetMap tags: `surface`, `landuse`, `leisure`, `natural`, `amenity`, `highway`. Roads and
    /// paths (lines) are laid at a width for their class, or their `width` tag.
    #[default]
    Osm,
    /// Naturvårdsverket's Nationella marktäckedata: a GeoTIFF of NMD class codes.
    Nmd,
    /// Soil types under the surface: SGU's soil map (Jordarter, `jg2_tx`), or soil names in English.
    Soil,
    /// A property naming the surface outright: `rain garden`, `drain`, `asphalt`, `grass`… (a field walk's kinds).
    Kind,
}

/// Footprints around the table, for the wind kernel only (#488).
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct WindContext {
    /// GeoJSON footprints. Those inside the table are left to `buildings`.
    pub path: String,
    /// How far past the table's edge they count, in metres.
    #[serde(default = "default_context_reach")]
    pub reach_m: f64,
}

/// The Universeum CFD's 500 m (`windContextMetres`).
pub const CONTEXT_REACH_M: f64 = 500.0;
/// The widest ring the scene takes, so a mistyped reach cannot ask for a huge mask.
pub const CONTEXT_REACH_MAX_M: f64 = 2000.0;
fn default_context_reach() -> f64 {
    CONTEXT_REACH_M
}

/// Where the water is: GeoJSON polygons, or a GeoTIFF mask (cells above 0.5 are water).
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Water {
    pub path: String,
    /// `EPSG:<code>` of a GeoTIFF mask that does not name its coordinate system itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crs: Option<String>,
}

impl Water {
    pub fn is_geotiff(&self) -> bool {
        let path = self.path.to_ascii_lowercase();
        path.ends_with(".tif") || path.ends_with(".tiff")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Basemap {
    #[serde(default = "default_background")]
    pub background: String,
    /// A MapLibre style URL, or null for no basemap.
    #[serde(default)]
    pub style: Option<String>,
}

impl Default for Basemap {
    fn default() -> Self {
        Self { background: default_background(), style: None }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Branding {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub logo: Option<String>,
    /// The line under the title on the controller's home screen, for visitors (#73).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub welcome: Option<String>,
    /// The languages visitors can switch between (#80), the first the table starts in:
    /// `["en", "sv"]`. Empty or one language: no switch.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub languages: Vec<String>,
    /// The site's own words in other languages, by language and then by the English text:
    /// `{ "sv": { "Sample district": "Exempelstadsdelen" } }`. Titles, the welcome line, button
    /// names, slide titles and the like. A layer's own words are in its package (`locales/`).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub translations: BTreeMap<String, BTreeMap<String, String>>,
}

/// The languages MR Studio's visitor screens speak (#80).
pub const LANGUAGES: [&str; 2] = ["en", "sv"];

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LayerRef {
    /// What the instance runs: a core layer id, a relative path to a site-only layer package,
    /// or `custom:<id>` for a custom layer saved in the site's `custom`.
    pub r#use: String,
    /// Names this instance. Unique in the whole scene, items included; steps and the session refer to it.
    pub id: String,
    /// Whether the layer starts active.
    #[serde(default)]
    pub active: bool,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub params: Map<String, Value>,
    /// How the layer is offered on the controller. What is left out comes from the layer package.
    #[serde(default, skip_serializing_if = "LayerButton::is_empty")]
    pub button: LayerButton,
    /// Ids of the layer's controls that the controller and phones do not show. The editor still does.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hide: Vec<String>,
    /// Instances that belong to this layer: shown while it is open, gone when it closes.
    /// Drawn on top of it, in this order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub items: Vec<LayerItem>,
    /// How Next moves through the layer, and for a sequence (a slideshow) the steps themselves.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub steps: Option<Steps>,
}

/// An instance owned by a layer (public transport inside a sun study, a data visual on a
/// slide). It has no button: it comes on and goes off with its layer.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LayerItem {
    pub r#use: String,
    pub id: String,
    /// Whether it comes on when its layer opens.
    #[serde(default = "yes", skip_serializing_if = "is_true")]
    pub active: bool,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub params: Map<String, Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hide: Vec<String>,
    /// For an item of a revealing layer (an X-ray glass, a Reveal line, #606): `1` puts it in the
    /// surface stack, shown outside the glass or on the other side of the line; `2` (or none) in
    /// the stack underneath, shown through it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stack: Option<u8>,
}

/// How Next moves through a layer (`docs/contracts/present.md`, Steps).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Steps {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<StepMode>,
    /// After the last step, back to the first.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r#loop: Option<bool>,
    /// What Next does when a step's sub-steps (category reveals, staged builds) are done.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reveal: Option<Reveal>,
    /// How a sequence goes from one step to the next, unless a step says otherwise (#43).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition: Option<StepTransition>,
    /// How long that transition takes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition_s: Option<f64>,
    /// The steps of a sequence: other instances shown one after another. Only for layers
    /// whose layer.json says `"sequence": true`, such as the slideshow.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sequence: Vec<SequenceStep>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum StepMode {
    Manual,
    Timed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "kebab-case")]
pub enum Reveal {
    /// Next stops at the last sub-step; moving on needs Shift+Next (the Chalmers demo).
    Stop,
    /// Next moves on to the next step after the last sub-step.
    ThenNext,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Transition {
    Cut,
    Fade,
}

/// How a sequence goes from one step to the next (#43). `Fade` cross-fades the two layers;
/// `Dip` fades the old one out to the empty map, then the new one in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum StepTransition {
    Cut,
    Fade,
    Dip,
}

/// One step of a sequence. It shows another instance: a layer of the scene (which keeps its
/// own button) or one of the sequence's own items (which exist only inside it).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SequenceStep {
    /// The instance id this step shows.
    pub layer: String,
    /// Params the instance takes for this step only, such as another hour of the day.
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub params: Map<String, Value>,
    /// How long the step stays in timed mode.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_s: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition: Option<StepTransition>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition_s: Option<f64>,
    /// Overrides the sequence's `reveal` for this step.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next: Option<Reveal>,
    /// For the controller's info strip. The table never shows them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// What the guide says at this step (#98). Shown on the guide's phone and in the editor,
    /// never on the table or the visitors' controller.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

/// The button that opens a layer on the controller: the words and icon the site's
/// author chose for it, and where on the controller it sits.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LayerButton {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1, max = 40))]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(length(max = 200))]
    pub description: Option<String>,
    /// An icon name from the editor's set, such as `sun` or `route`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(regex(pattern = r"^[a-z0-9-]{1,40}$"))]
    pub icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side: Option<ButtonSide>,
    /// The group of buttons it sits in on its rail, such as "Simulations".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1, max = 40))]
    pub group: Option<String>,
    /// Its place in the rail; lower first. Buttons without one follow the scene order.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub order: Option<f64>,
    /// Kept off the controller and phones without taking the layer out of the table (#58).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    /// Who made what the layer shows, as one line under its name on the controller (#659),
    /// such as "Drawings by the original artist".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(length(max = 200))]
    pub credit: Option<String>,
    /// How the controller shows the layer's legend (#660). Without it, `auto`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub legend: Option<LegendMode>,
    /// "How this works", written for this table (#1024): boxes of a heading and text, such as
    /// "What you are seeing" or "Built on". When there are any, they replace the layer's own.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[schemars(length(max = 6))]
    pub info: Vec<InfoBox>,
}

/// One box of a layer's "How this works" (#1024): a heading and plain text, where links and
/// DOIs become links.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct InfoBox {
    #[schemars(length(min = 1, max = 60))]
    pub title: String,
    #[schemars(length(min = 1, max = 1200))]
    pub text: String,
}

/// How much of a layer's legend the controller shows (#660).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum LegendMode {
    /// Every row, in as many columns as it takes to fit the centre without scrolling.
    Auto,
    /// Every row, one under the other.
    Full,
    /// Small swatches in columns, for a long legend.
    Compact,
    /// No legend on the controller.
    Off,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum ButtonSide {
    Left,
    Right,
}

impl LayerButton {
    pub const MAX_NAME: usize = 40;
    pub const MAX_DESCRIPTION: usize = 200;
    pub const MAX_CREDIT: usize = 200;
    pub const MAX_INFO: usize = 6;
    pub const MAX_INFO_TITLE: usize = 60;
    pub const MAX_INFO_TEXT: usize = 1200;

    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    /// What is wrong with it, in the author's terms.
    pub fn problem(&self) -> Option<String> {
        let length = |text: &Option<String>| text.as_deref().map_or(0, |t| t.chars().count());
        if self.name.as_deref().is_some_and(|n| n.trim().is_empty()) {
            return Some("a button name cannot be blank".into());
        }
        if length(&self.name) > Self::MAX_NAME {
            return Some(format!("a button name is at most {} characters", Self::MAX_NAME));
        }
        if length(&self.credit) > Self::MAX_CREDIT {
            return Some(format!("a credit line is at most {} characters", Self::MAX_CREDIT));
        }
        if length(&self.description) > Self::MAX_DESCRIPTION {
            return Some(format!("a button description is at most {} characters", Self::MAX_DESCRIPTION));
        }
        if self.icon.as_deref().is_some_and(|icon| !crate::is_instance_id(icon)) {
            return Some("a button icon is a name in lowercase letters, digits and dashes".into());
        }
        if self.group.as_deref().is_some_and(|g| g.trim().is_empty()) || length(&self.group) > Self::MAX_NAME {
            return Some(format!("a button group is a name of 1 to {} characters", Self::MAX_NAME));
        }
        if self.order.is_some_and(|o| !o.is_finite()) {
            return Some("a button order is a number".into());
        }
        if self.info.len() > Self::MAX_INFO {
            return Some(format!("How this works has at most {} boxes", Self::MAX_INFO));
        }
        for info in &self.info {
            let title = info.title.trim().chars().count();
            if title == 0 || title > Self::MAX_INFO_TITLE {
                return Some(format!("a How this works heading is 1 to {} characters", Self::MAX_INFO_TITLE));
            }
            let text = info.text.trim().chars().count();
            if text == 0 || text > Self::MAX_INFO_TEXT {
                return Some(format!("a How this works box holds 1 to {} characters", Self::MAX_INFO_TEXT));
            }
        }
        None
    }
}

/// A custom layer: a recipe of blocks the layer editor saves (#38), run by the runtime
/// without code of its own. data, then look, motion and interaction, in that order.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CustomLayer {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    /// `base`, `ambient`, `analysis` (the default) or `media`, as in layer.json.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    /// What it shows: datasets of the site, files in the site, or map services.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub data: Vec<RecipeData>,
    /// How each dataset is drawn (2D only): points, lines, fills, rasters and their styles.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub look: Vec<RecipeBlock>,
    /// What moves: reveals, pulses, particles, attractors, time.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub motion: Vec<RecipeBlock>,
    /// What a visitor can do: tap, step, pointer.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub interaction: Vec<RecipeBlock>,
    /// How the layer comes onto the table and leaves it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enter: Option<Transition>,
    /// Controls, as in layer.json. A control's `bind` names the block prop it drives: `look.<block id>.<prop>`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub controls: Vec<Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub legend: Vec<LegendItem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attract: Option<Attract>,
}

/// One source of a custom layer. Exactly one of `dataset`, `path`, `wms` and `tiles`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RecipeData {
    pub id: String,
    /// A named dataset of the site (`data`, or the scene's buildings, trees and terrain).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dataset: Option<String>,
    /// A file in the site folder: GeoJSON, GeoTIFF, CSV points, an image or a video.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wms: Option<Wms>,
    /// An XYZ tile URL template with `{z}`, `{x}` and `{y}`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tiles: Option<String>,
}

impl RecipeData {
    pub fn sources(&self) -> usize {
        [self.dataset.is_some(), self.path.is_some(), self.wms.is_some(), self.tiles.is_some()].iter().filter(|s| **s).count()
    }
}

/// A WMS map. Sign-in, when the service needs it, comes from the app's Sources manager by
/// `source`; nothing secret is in the site.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Wms {
    pub url: String,
    pub layers: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub styles: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

/// One block in a custom layer's recipe. The block names are the SDK's (docs/blocks.md).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RecipeBlock {
    /// Names the block so controls and other blocks can refer to it.
    pub id: String,
    /// Which block: `points`, `lines`, `fill`, `raster`, `glow`, `pulse`, `particles`, `tap-info`…
    pub block: String,
    /// The data it draws or reads, by `data[].id`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<String>,
    /// For motion and interaction: the look block it acts on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<String>,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub props: Map<String, Value>,
}

/// The table's palette: one of the built-in sets the SDK knows (`night` when missing) and
/// the slots this table overrides, by slot name, as `#rrggbb`. Layers and custom layers
/// refer to slots (`@accent`, `@cat3`), so changing the palette recolours them all.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Palette {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(regex(pattern = r"^[a-z0-9-]{1,40}$"))]
    pub set: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[schemars(extend("propertyNames" = { "pattern": "^[a-z0-9-]{1,40}$" }, "additionalProperties" = { "type": "string", "pattern": "^#[0-9a-fA-F]{6}$" }))]
    pub slots: BTreeMap<String, String>,
}

impl Palette {
    /// Whether a value is a colour a slot can hold: `#rrggbb`.
    pub fn is_colour(value: &str) -> bool {
        value.len() == 7 && value.starts_with('#') && value[1..].chars().all(|c| c.is_ascii_hexdigit())
    }
}

/// One row of a layer's legend on the controller (present.md, Stage).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LegendItem {
    pub id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shape: Option<String>,
}

/// The effect behind a layer on the controller's attract loop (present.md, Button).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Attract {
    pub effect: String,
}

impl LayerRef {
    /// The id this entry's state is keyed by.
    pub fn instance_hint(&self) -> &str {
        &self.id
    }

    /// The default id for an entry that uses `use`: the last segment of a path, or the custom layer's id.
    pub fn default_id(r#use: &str) -> &str {
        let name = r#use.strip_prefix(CUSTOM_PREFIX).unwrap_or(r#use);
        name.trim_end_matches('/').rsplit('/').next().unwrap_or(name)
    }
}

/// What `use` starts with for a custom layer saved in the site.
pub const CUSTOM_PREFIX: &str = "custom:";

/// Whether a string can be a layer instance id: lowercase letters, digits and dashes.
pub fn is_instance_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 40 && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SiteManifest {
    pub format: u32,
    pub id: String,
    pub name: String,
    pub origin: LonLat,
    pub extent: Extent,
    #[serde(default)]
    pub timezone: Option<String>,
    #[serde(default)]
    pub table: Option<Table>,
    pub scene: SceneSpec,
    /// The table's library: every dataset, by id (docs/authoring-model.md, "Data").
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub data: BTreeMap<String, crate::model::Data>,
    #[serde(default)]
    pub basemap: Basemap,
    /// Every layer, by id. Each is defined once; everything else refers to it by id.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub layers: BTreeMap<String, crate::model::Layer>,
    /// Every layer set, reveal and slideshow, by id.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub groups: BTreeMap<String, crate::model::Group>,
    /// Base: drawn under everything (the base map).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub base: Vec<crate::model::Member>,
    /// At rest: plays while the table is idle and steps aside when anything opens.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub at_rest: Vec<crate::model::Member>,
    /// The controller's list, in rail order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub top: Vec<crate::model::TopItem>,
    /// The labels the controller's list uses, in the order their groups of buttons sit.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub labels: Vec<crate::model::Label>,
    /// The table's colours (#93): a built-in set and the slots this table changes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub palette: Option<Palette>,
    #[serde(default)]
    pub tv: Option<Value>,
    /// Outside compute the table's layers reach through the host (#278): programs the host
    /// starts beside the table (a Python model in its own venv) or addresses it forwards to.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub services: Vec<Service>,
    /// How the table's surfaces render (#134): `{ "quality": "draft" | "good" | "best", "sounds": 0..1 }`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display: Option<Value>,
    #[serde(default)]
    pub branding: Branding,
    /// Where the table's data came from and on what terms (#731): sources, licences, credits
    /// and whether a file may travel with the table. See `data_licences.rs`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub data_licences: Vec<crate::DataLicence>,
}

/// `calibration.json`: how the table window shows the site on the physical table.
/// The host keeps the projector calibration of the model surface in the same file under
/// `projector`; that key, and any other, is left to its owner.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Calibration {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub table: Option<TableCalibration>,
}

/// The map view the projector needs for the image to land on the physical model.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TableCalibration {
    pub center: LonLat,
    /// Web map zoom (512 px tiles) at the window size the table was calibrated at.
    pub zoom: f64,
    /// Compass bearing of the window's "up", clockwise from north.
    pub bearing: f64,
    /// The window size the zoom belongs to. With it, the view survives a change of resolution.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window: Option<WindowSize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct WindowSize {
    pub width_px: f64,
    pub height_px: f64,
}

fn yes() -> bool {
    true
}
fn is_true(value: &bool) -> bool {
    *value
}
fn one() -> f64 {
    1.0
}
fn default_height_property() -> String {
    "height".into()
}
fn default_building_height() -> f64 {
    12.0
}
fn default_tree_height() -> f64 {
    8.0
}
fn default_crown_radius() -> f64 {
    3.0
}
fn default_background() -> String {
    "#0b0e14".into()
}

/// A dataset from a web feed (#820). Contract in docs/contracts/site.md, "Feeds".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Feed {
    /// Its name for people. Default: the dataset's name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// The connection in Sources it is fetched through (its id), which holds the server and any key.
    pub source: String,
    /// The address on that server: a path such as `/v1/events?lang=en`, added to the
    /// connection's address, or a whole address on the same server.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub path: String,
    /// Where the list of items is in a JSON answer, as dotted keys (`events`, `data.items`).
    /// Needed for paging; pages' lists are joined into one answer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub list: Option<String>,
    /// How to ask for the next page. Without it, one request.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pages: Option<FeedPages>,
    /// Minutes between fetches. Default 60; at least 5.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub every_min: Option<f64>,
    /// The ready-made reading this feed was set up with (`goteborg-co`), for the editor.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    /// The table's venue list for this feed (#825), a CSV in the site folder (`name`, `aliases`,
    /// `lon`, `lat`): items without coordinates take their venue's spot.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub venues: Option<String>,
    /// Which field fills each role of an item (#822): `{ "title": "title.rendered", "dates":
    /// "information.dates", "lat": "...", "keep": ["pricing.free"] }`. Guessed when left out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mapping: Option<FeedMapping>,
    /// The category map (#826): the provider's categories folded into groups, tried in order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub groups: Vec<FeedGroup>,
    /// The credit the source asks for (#831), shown while a layer reading this feed is on:
    /// "Source: goteborg.com/Göteborg & Co".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credit: Option<String>,
    /// Its licence, named beside the credit: "CC BY 4.0".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub licence: Option<String>,
    /// The group of items no group takes. Default "Other".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub other_group: Option<String>,
    /// Its colour: a palette slot or `#rrggbb`. Default `@neutral`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub other_colour: Option<String>,
}

/// A group of a feed's category map (#826).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FeedGroup {
    pub name: String,
    /// A palette slot (`@cat1`) or `#rrggbb`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub colour: Option<String>,
    /// The provider's categories it takes, compared without case, accents or punctuation.
    #[serde(default, rename = "match")]
    pub matches: Vec<String>,
    /// Only in this season, `MM-DD/MM-DD`; it may wrap the new year (`11-15/01-06`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub season: Option<String>,
}

/// Which field of a feed's rows fills each role (#822). Fields are dotted paths in the rows.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FeedMapping {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<String>,
    /// A list of dates, each with its own start and end.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dates: Option<String>,
    /// When it repeats (#824): an iCal RRULE or weekly opening hours such as "Tue–Sun 11–17".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repeat: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lat: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub address: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub free: Option<String>,
    /// Other fields to carry onto the table. Pictures never are (their rights are the photographer's).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub keep: Vec<String>,
}

impl Feed {
    pub const MIN_EVERY_MIN: f64 = 5.0;
    pub const DEFAULT_EVERY_MIN: f64 = 60.0;
    pub const MAX_PAGES: u32 = 50;

    /// Minutes between fetches, as used.
    pub fn every_min(&self) -> f64 {
        self.every_min.unwrap_or(Self::DEFAULT_EVERY_MIN).max(Self::MIN_EVERY_MIN)
    }
}

/// How a feed asks for its pages (#820).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FeedPages {
    /// `page` (1, 2, 3…), `offset` (0, size, 2 × size…) or `next` (an address in the answer).
    pub by: FeedPaging,
    /// The query parameter that carries the page or offset (`page`, `offset`, `start`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub param: Option<String>,
    /// The query parameter for the page size (`per_page`, `limit`), and the size asked for.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size_param: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u32>,
    /// With `by: next`, where the next page's address is in the answer, as dotted keys (`links.next`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next: Option<String>,
    /// The most pages fetched. Default and most: 50.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum FeedPaging {
    Page,
    Offset,
    Next,
}

/// One outside service (#278). Exactly one of `run` and `url`. Contract in docs/contracts/site.md.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Service {
    /// What layers call it by: `requires.services` and `ctx.service(id)`.
    pub id: String,
    /// Its name for people, in the operator's view. Default: the id.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// A program the host starts with the table and keeps running.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run: Option<ServiceRun>,
    /// A service that runs elsewhere, such as `https://ecom.example.org`. The host forwards to it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// The path that answers 200 when the service is ready. Default `/`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub health: Option<String>,
}

/// How the host starts a service of this site.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ServiceRun {
    /// Its folder, relative to the site, for example `services/ecom`.
    pub cwd: String,
    /// The program and its arguments. `{port}` is the port the host picked for it, and
    /// `{python}` the Python of `venv` (or of this computer when there is none).
    pub command: Vec<String>,
    /// A virtual environment, relative to `cwd`, for example `.venv`. The host makes it on the
    /// first start when it is missing, and installs `requirements` into it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub venv: Option<String>,
    /// A requirements file, relative to `cwd`, installed when the venv is made or the file changed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requirements: Option<String>,
    /// Extra environment variables. `{port}` is filled in here too. Keys go in Sources and keys, never here.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub env: BTreeMap<String, String>,
    /// Environment variables filled from Sources and keys when the service starts (#972): the
    /// variable, then the source's id for its key, or `<id>.user` for its user name. For example
    /// `{ "GRB_WLSACCESSID": "gurobi.user", "GRB_LICENSEID": "gurobi" }`. The key stays on
    /// the computer that runs the table; site.json only names it.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub secrets: BTreeMap<String, String>,
    /// Seconds the service may take to answer its health path after it starts. Default 60.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_s: Option<f64>,
}
