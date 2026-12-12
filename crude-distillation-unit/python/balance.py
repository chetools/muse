"""Mass balance and furnace duty model for the crude oil atmospheric
distillation unit shown in the process flow diagram.

The model is a material balance on the crude oil feed, based on the cut yields, together with a
sensible-heat estimate of the fired furnace duty. It performs no
separation calculation: the product distribution is prescribed by the
cut yields supplied as inputs, and the closing remainder is obtained
by difference, so the product flow rates and the closing remainder sum to the crude feed rate exactly.

Symbols:
  feed_rate: crude oil feed rate, in kilogram per hour (kg/h).
  yields_pct: the five product cut yields, each a yield_pct value in
    the order of PRODUCTS.
  yield_pct: product cut yield, in mass per cent of the crude feed
    (mass of the cut divided by the mass of crude feed, multiplied
    by 100). A single yield value taken from yields_pct in the
    product-flow calculation is denoted y, also in mass per cent.
  product flow rate: feed_rate multiplied by y and divided
    by 100, in kg/h.
  closing remainder: crude feed rate minus the sum of the five
    product flow rates, in kg/h. The remainder represents fuel gas,
    sour water, brine and losses on the crude-feed basis of the
    model; the full unit balance, which carries wash water and
    stripping steam as additional inputs, is stated in the Product
    slate section of the Process panel of the host page.
  desalted_rate: desalted crude flow rate through the furnace, in
    kg/h, taken as the crude feed rate multiplied by the design
    ratio 845000/850000 from the design basis. The desalted rate is
    lower than the crude feed rate because desalting withdraws
    45,000 kg/h of brine against the 40,000 kg/h of wash water
    added: the mass removed is the dissolved salts, sediment and
    produced water carried out in the brine, a net removal of
    5,000 kg/h at the design basis.
  specific heat capacity (cp): mean specific heat capacity of the
    desalted crude over the furnace temperature interval, in
    kilojoule per kilogram per kelvin (kJ/(kg K)).
  furnace outlet temperature (t_out) and furnace inlet temperature
    (t_in): in degree Celsius; a temperature difference in degree
    Celsius is equal to the same difference in kelvin.
  furnace duty (duty): desalted_rate multiplied by cp multiplied by
    (t_out - t_in), converted from kilojoule per hour to kilowatt
    by division by 3600, reported in kilowatt (kW) and in megawatt
    (MW, 1 MW = 1000 kW). The scope of the estimate is stated in
    the Furnace duty estimate section of the Theory panel.
"""

# Design-basis product cuts: (product name, design flow
# rate in kg/h at the design crude feed rate, default yield in mass
# per cent of the crude feed rate). The default yields are the design
# flow rates divided by the design crude feed rate of 850000 kg/h,
# rounded to one decimal place.
DESIGN_FEED_RATE = 850000.0
PRODUCTS = [
    ("Light naphtha", 55000.0, 6.5),
    ("Heavy naphtha", 85000.0, 10.0),
    ("Kerosene", 120000.0, 14.1),
    ("Light gas oil", 150000.0, 17.6),
    ("Atmospheric residue", 425000.0, 50.0),
]
REMAINDER_NAME = "Fuel gas, sour water, brine and losses (closing remainder)"
FURNACE_INLET_TEMPERATURE = 250.0
DESALTED_RATIO = 845000.0 / 850000.0


def product_flows(feed_rate, yields_pct):
    """Product flow rates in kg/h, one per yield in yields_pct.

    yields_pct is a sequence of five yields in mass per cent, in the
    order of PRODUCTS; y is one yield value taken from yields_pct,
    in mass per cent.
    """
    return [feed_rate * y / 100.0 for y in yields_pct]


def closing_remainder(feed_rate, flows):
    """Closing remainder in kg/h: feed_rate minus the sum of flows."""
    return feed_rate - sum(flows)


def furnace_duty_kw(desalted_rate, cp, t_out, t_in=FURNACE_INLET_TEMPERATURE):
    """Sensible-heat furnace duty in kW (see the module docstring)."""
    return desalted_rate * cp * (t_out - t_in) / 3600.0


def run_model(feed_rate, yields_pct, t_out, cp):
    """Run the material balance and the furnace duty estimate.

    Returns a dictionary with the product rows (name, yield in mass
    per cent, flow rate in kg/h), the closing remainder, the desalted
    crude flow rate in kg/h, and the furnace duty in kW and in MW.
    Raises ValueError on an input outside its physical range; the
    message is plain language for display on the host page.
    """
    if feed_rate <= 0:
        raise ValueError("The crude oil feed rate must be positive.")
    if len(yields_pct) != len(PRODUCTS):
        raise ValueError("Five product cut yields are required.")
    if any(y < 0 for y in yields_pct):
        raise ValueError("A product cut yield must not be negative.")
    if sum(yields_pct) > 100.0:
        raise ValueError("The product cut yields must not sum to more than 100 mass per cent.")
    if cp <= 0:
        raise ValueError("The mean specific heat capacity must be positive.")
    if t_out <= FURNACE_INLET_TEMPERATURE:
        raise ValueError("The furnace outlet temperature must exceed the furnace inlet temperature of 250 degree Celsius.")
    flows = product_flows(feed_rate, yields_pct)
    remainder = closing_remainder(feed_rate, flows)
    desalted = feed_rate * DESALTED_RATIO
    duty = furnace_duty_kw(desalted, cp, t_out)
    # In the comprehension below, name is a product name, design_flow
    # is its design flow rate in kg/h and default_yield its default
    # yield in mass per cent (both from PRODUCTS, unused here),
    # yield_value is the supplied yield in mass per cent, and
    # flow_value is the computed product flow rate in kg/h.
    rows = [
        {"name": name, "yield_pct": yield_value, "flow_kg_h": flow_value}
        for (name, design_flow, default_yield), yield_value, flow_value
        in zip(PRODUCTS, yields_pct, flows)
    ]
    rows.append({
        "name": REMAINDER_NAME,
        "yield_pct": 100.0 - sum(yields_pct),
        "flow_kg_h": remainder,
    })
    return {
        "feed_rate_kg_h": feed_rate,
        "rows": rows,
        "remainder_kg_h": remainder,
        "desalted_rate_kg_h": desalted,
        "furnace_duty_kw": duty,
        "furnace_duty_mw": duty / 1000.0,
    }


def design_slate_check():
    """Anchor check on the design basis slate.

    Returns True when the design slate closes at the design total
    stated in the Product slate section of the Process panel, where
    the full unit balance and its figures stand.
    """
    products = sum(design_flow for product_name, design_flow, default_yield in PRODUCTS)
    outputs = products + 10000.0 + 14000.0 + 45000.0
    inputs = 850000.0 + 40000.0 + 14000.0
    return outputs == inputs == 904000.0
