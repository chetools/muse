# /// script
# requires-python = ">=3.11"
# dependencies = ["marimo", "plotly"]
# ///
import marimo

__generated_with = "0.25.1"
app = marimo.App(width="medium")


@app.cell
def _():
    import marimo as mo
    return (mo,)


@app.cell
def _(mo):
    mo.md(r"""
    # Crude oil atmospheric distillation unit: balance model breakdown

    Edit a value in the inputs cell and re-run; every downstream cell recomputes. Run all cells once after opening. If the plotly package is missing, use the installer cell below.
    """)
    return


@app.cell
def _(mo, sys):
    import subprocess as _subprocess
    try:
        import plotly
        _plotly_state = 'plotly available'
    except ImportError:
        _subprocess.check_call([sys.executable, '-m', 'pip', 'install', 'plotly>=5.15'])
        _plotly_state = 'plotly installed'
    mo.md('Package check: ' + _plotly_state)
    return


@app.cell
def _(mo):
    import sys
    import types as _types
    import plotly.graph_objects as go
    _SRC = r'''"""Mass balance and furnace duty model for the crude oil atmospheric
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
    '''
    _mod = _types.ModuleType('balance')
    exec(compile(_SRC, 'balance.py', 'exec'), _mod.__dict__)
    sys.modules['balance'] = _mod
    balance = _mod
    def make_fig(traces, **layout):
        return go.Figure(dict(data=traces, layout=layout))
    mo.md('Setup: balance model module loaded from the inlined source.')

    return (balance, go, make_fig, sys,)


@app.cell
def _(mo):
    mo.md(r"""
    ## Step 1: Inputs

    The inputs are plain values. The crude oil feed rate (feed_rate, in kg/h) takes the design value of 850,000 kg/h. The five product cut yields (each in mass per cent of the crude feed) are the design-basis slate yields: light naphtha 6.5, heavy naphtha 10.0, kerosene 14.1, light gas oil 17.6 and atmospheric residue 50.0. The furnace outlet temperature (t_out, in °C) is the design value of 365 °C, and the mean specific heat capacity of the desalted crude (cp, in kJ/(kg K)) takes the assumed value 2.2; the assumption is stated in the Theory panel.
    """)
    return


@app.cell
def _():
    feed_rate = 850000.0
    yields_pct = [6.5, 10.0, 14.1, 17.6, 50.0]
    t_out = 365.0
    cp = 2.2
    print('feed_rate =', feed_rate, 'kg/h')
    _out = None
    return (cp, feed_rate, t_out, yields_pct,)


@app.cell
def _(mo):
    mo.md(r"""
    ## Step 2: Product flow rates

    Each product flow rate (in kg/h) is computed by balance.product_flows from the feed rate and the cut yields, whose definition stands in the balance model listing. The yields themselves are set by the crude assay and the column cut points, which are defined in the Atmospheric column and Product slate sections of the Process panel.
    """)
    return


@app.cell
def _(balance, feed_rate, yields_pct):
    flows = balance.product_flows(feed_rate, yields_pct)
    for (name, design_flow, default_yield), flow in zip(balance.PRODUCTS, flows):
        print(name, '=', round(flow, 1), 'kg/h')
    _out = None
    return (default_yield, design_flow, flow, flows, name,)


@app.cell
def _(mo):
    mo.md(r"""
    ## Step 3: Closing remainder and design anchor

    The closing remainder (in kg/h) is the crude feed rate minus the sum of the five product flow rates. The anchor assertion checks the design basis itself against the full unit balance stated in the Product slate section of the Process panel. A failure of the assertion stops the breakdown loudly.
    """)
    return


@app.cell
def _(balance, feed_rate, flows):
    remainder = balance.closing_remainder(feed_rate, flows)
    assert abs(sum(flows) + remainder - feed_rate) < 1e-6
    assert balance.design_slate_check()
    print('closing remainder =', round(remainder, 1), 'kg/h')
    print('design slate anchor: PASS (904000 kg/h on each side)')
    _out = None
    return (remainder,)


@app.cell
def _(mo):
    mo.md(r"""
    ## Step 4: Furnace duty estimate

    The desalted crude flow rate through the furnace (in kg/h) is the crude feed rate multiplied by the design ratio 845,000/850,000; the rate is lower than the feed rate because desalting removes salts, sediment and produced water in the brine (Desalter section of the Process panel). The furnace duty estimate (in kW) is the desalted rate multiplied by the mean specific heat capacity and by the temperature rise from the furnace inlet temperature of 250 °C to the outlet temperature, divided by 3600 to convert kilojoule per hour to kilowatt. The scope of the estimate is stated in the Furnace duty estimate section of the Theory panel.
    """)
    return


@app.cell
def _(balance, cp, feed_rate, t_out):
    desalted_rate = feed_rate * balance.DESALTED_RATIO
    duty_kw = balance.furnace_duty_kw(desalted_rate, cp, t_out)
    print('desalted crude rate =', round(desalted_rate, 1), 'kg/h')
    print('furnace duty (sensible heat) =', round(duty_kw, 1), 'kW =', round(duty_kw / 1000.0, 2), 'MW')
    _out = None
    return (desalted_rate, duty_kw,)


@app.cell
def _(mo):
    mo.md(r"""
    ## Step 5: Product slate chart

    The chart displays the product flow rates of the slate, including the closing remainder, in kg/h. The bar colours are taken from the Okabe-Ito palette, a set of colours chosen so that categories remain distinguishable for readers with colour-vision deficiency and in greyscale printing; each bar is labelled by its product name in the legend. In the code below, product_name is a product name, design_flow its design flow rate in kg/h and default_yield its default yield in mass per cent (both from balance.PRODUCTS, unused here), and in the trace comprehension name, value and colour are the product name, its flow rate in kg/h and its bar colour.
    """)
    return


@app.cell
def _(balance, flows, make_fig, name, remainder):
    names = [product_name for product_name, design_flow, default_yield in balance.PRODUCTS] + ['Closing remainder']
    values = flows + [remainder]
    colours = ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9']
    traces = [dict(type='bar', x=['Product slate'], y=[value], name=name, marker=dict(color=colour)) for name, value, colour in zip(names, values, colours)]
    _fig1 = make_fig(traces, xaxis=dict(title=''), yaxis=dict(title='Flow (kg/h)'), legend=dict(x=1.02, y=1.0, xanchor='left', yanchor='top'), margin=dict(r=220))
    print('chart traces:', len(traces))
    _fig1
    return (colours, names, traces, values,)


@app.cell
def _(mo):
    mo.md(r"""
    ## Step 6: Limiting case: zero cut yields

    With every cut yield set to zero mass per cent, every product flow rate is zero and the closing remainder equals the crude feed rate. The limiting case confirms that the remainder is obtained by difference and that no product flow is created by the model itself.
    """)
    return


@app.cell
def _(balance, feed_rate):
    zero_flows = balance.product_flows(feed_rate, [0.0, 0.0, 0.0, 0.0, 0.0])
    zero_remainder = balance.closing_remainder(feed_rate, zero_flows)
    assert zero_flows == [0.0, 0.0, 0.0, 0.0, 0.0]
    assert zero_remainder == feed_rate
    print('limiting case: PASS (remainder = feed rate)')
    _out = None
    return (zero_flows, zero_remainder,)


if __name__ == "__main__":
    app.run()
