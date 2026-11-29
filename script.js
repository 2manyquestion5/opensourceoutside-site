document.addEventListener('DOMContentLoaded', () => {
    const zones = [
        { id: 1, name: 'Central Plaza', status: 'healthy', desc: 'Main public square. Paving and benches maintained by neighborhood volunteers.', history: 'Last improved 2 weeks ago with native plant boxes.' },
        { id: 2, name: 'North Greenway', status: 'needs-care', desc: 'Walking path alongside the canal. Overgrown brush reported.', history: 'Scheduled for community pruning next Saturday.' },
        { id: 3, name: 'Community Garden', status: 'upgrading', desc: 'Shared vegetable beds and composting station.', history: 'Adding a new rainwater harvesting barrel today.' },
        { id: 4, name: 'East Pavilion', status: 'healthy', desc: 'Shaded shelter with open-source blueprints available online.', history: 'Roof sealant refreshed last month.' },
        { id: 5, name: 'South Pocket Park', status: 'needs-care', desc: 'Small corner park with seating and a little free library.', history: 'Library door needs hinge oiling.' },
        { id: 6, name: 'West Bicycle Hub', status: 'healthy', desc: 'Self-service repair stand and air pump.', history: 'Pump pressure checked and calibrated yesterday.' },
        { id: 7, name: 'Civic Commons', status: 'upgrading', desc: 'Open bulletin boards and digital display kiosk.', history: 'Upgrading firmware to open-source v4 release.' },
        { id: 8, name: 'River Boardwalk', status: 'healthy', desc: 'Wooden boardwalk overlooking the water.', history: 'Annual board check completed successfully.' }
    ];

    const mapGrid = document.getElementById('city-map');
    const assetDetail = document.getElementById('asset-detail');

    function renderMap() {
        mapGrid.innerHTML = '';
        zones.forEach(zone => {
            const cell = document.createElement('div');
            cell.className = `map-cell ${zone.status}`;
            cell.innerHTML = `<strong>${zone.name}</strong><br><small>${zone.status.replace('-', ' ')}</small>`;
            cell.addEventListener('click', () => showDetail(zone));
            mapGrid.appendChild(cell);
        });
    }

    function showDetail(zone) {
        assetDetail.innerHTML = `
            <h3>${zone.name}</h3>
            <p><strong>Status:</strong> <span style="text-transform: capitalize;">${zone.status.replace('-', ' ')}</span></p>
            <p>${zone.desc}</p>
            <p><strong>Maintenance Note:</strong> ${zone.history}</p>
            <button id="improve-btn" style="background: #319795; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer; margin-top: 5px;">Log Improvement</button>
        `;

        document.getElementById('improve-btn').addEventListener('click', () => {
            zone.status = 'healthy';
            zone.history = 'Improved by community member just now!';
            renderMap();
            showDetail(zone);
        });
    }

    renderMap();
});