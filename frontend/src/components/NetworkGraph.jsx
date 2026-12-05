import React, { useRef, useEffect, useState } from 'react';
import * as d3 from 'd3';
import { useToast } from './ToastProvider';

const NetworkGraph = ({ contacts, onContactClick }) => {
    const { addToast } = useToast();
    const svgRef = useRef();
    const wrapperRef = useRef();
    const zoomBehaviorRef = useRef(null);
    const fitTransformRef = useRef(null);
    const [viewMode, setViewMode] = useState('contacts');

    const handleZoomBy = (factor) => {
        if (!svgRef.current || !zoomBehaviorRef.current) return;
        d3.select(svgRef.current).transition().duration(200).call(zoomBehaviorRef.current.scaleBy, factor);
    };

    const handleResetZoom = () => {
        if (!svgRef.current || !zoomBehaviorRef.current || !fitTransformRef.current) return;
        d3.select(svgRef.current).transition().duration(250).call(zoomBehaviorRef.current.transform, fitTransformRef.current);
    };

    useEffect(() => {
        if (!contacts || contacts.length === 0) return;

        const width = wrapperRef.current.clientWidth || 800;
        const height = wrapperRef.current.clientHeight || 600;
        const isMobile = width <= 640;

        d3.select(svgRef.current).selectAll('*').remove();

        const nodesMap = new Map();
        
        // Add Me node
        nodesMap.set('Me', { id: 'Me', name: 'Me', group: 'me', radius: 40 });

        const links = [];

        const getContactId = (c) => `contact-${c.id || c.name}`;

        if (viewMode === 'contacts') {
            // Pass 1: Add all known contacts
            contacts.forEach(contact => {
                const contactId = getContactId(contact);
                if (!nodesMap.has(contactId)) {
                    nodesMap.set(contactId, { id: contactId, name: contact.name, group: contact.relation, radius: 25 });
                }
            });

            // Pass 2: Establish links and identify existing connectors
            contacts.forEach(contact => {
                const contactId = getContactId(contact);

                if (contact.connected_by) {
                    const connectorName = contact.connected_by.trim();
                    let connectorId = `connector-${connectorName.toLowerCase()}`;

                    // Match existing contact by name (case-insensitive) to avoid duplicates
                    const existingContact = contacts.find(c => c.name && c.name.toLowerCase() === connectorName.toLowerCase());
                    if (existingContact) {
                        connectorId = getContactId(existingContact);
                    }

                    if (!nodesMap.has(connectorId)) {
                        // Create an intermediary node for the connector if it doesn't exist
                        nodesMap.set(connectorId, { id: connectorId, name: connectorName, group: 'Connector', radius: 20 });
                        links.push({ source: 'Me', target: connectorId });
                    }
                    
                    if (connectorId !== contactId) {
                        links.push({ source: connectorId, target: contactId });
                    }
                } else {
                    links.push({ source: 'Me', target: contactId });
                }
            });
        } else {
            // viewMode === 'companies'
            
            // First count company connections to scale size
            const companyConnections = {};
            contacts.forEach(contact => {
                const companyName = contact.company ? contact.company.trim() : 'Independent';
                const cKey = companyName.toLowerCase();
                companyConnections[cKey] = (companyConnections[cKey] || 0) + 1;
            });
            
            const counts = Object.values(companyConnections);
            const minConn = counts.length > 0 ? Math.min(...counts) : 0;
            const maxConn = counts.length > 0 ? Math.max(...counts) : 0;
            
            const MIN_RADIUS = 32;
            const MAX_RADIUS = 80;
            
            const getCompanyRadius = (count) => {
                if (maxConn === minConn) return MIN_RADIUS;
                return MIN_RADIUS + (Math.sqrt(count - minConn) / Math.sqrt(maxConn - minConn)) * (MAX_RADIUS - MIN_RADIUS);
            };

            contacts.forEach(contact => {
                const contactId = getContactId(contact);
                const companyName = contact.company ? contact.company.trim() : 'Independent';
                const cKey = companyName.toLowerCase();
                const companyId = `company-${cKey}`;

                // Add Company Node if not exists
                if (!nodesMap.has(companyId)) {
                    nodesMap.set(companyId, { 
                        id: companyId, 
                        name: companyName, // preserve original casing for display
                        group: 'Company', 
                        radius: getCompanyRadius(companyConnections[cKey]),
                        link: contact.link
                    });
                    links.push({ source: 'Me', target: companyId });
                } else if (contact.link && !nodesMap.get(companyId).link) {
                    nodesMap.get(companyId).link = contact.link;
                }

                // Add Contact Node
                if (!nodesMap.has(contactId)) {
                    nodesMap.set(contactId, { id: contactId, name: contact.name, group: contact.relation, radius: 20 });
                }

                // Link Company to Contact
                links.push({ source: companyId, target: contactId });
            });
        }

        const nodes = Array.from(nodesMap.values());

        const svg = d3.select(svgRef.current)
            .attr("width", width)
            .attr("height", height)
            .style("background", "var(--bg, #ffffff)")
            .style("overflow", "hidden")
            .style("touch-action", "none");

        const g = svg.append("g");

        const simulation = d3.forceSimulation(nodes)
            .force("link", d3.forceLink(links).id(d => d.id).distance(viewMode === 'companies' ? 125 : 90))
            .force("charge", d3.forceManyBody().strength(-270))
            .force("center", d3.forceCenter(width / 2, height / 2))
            .force("collide", d3.forceCollide().radius(d => d.radius + (isMobile ? 22 : 16)));

        // Fast-forward simulation to pre-calculate layout
        simulation.stop();
        for (let i = 0; i < 300; ++i) simulation.tick();

        // Calculate graph bounds
        const minX = d3.min(nodes, d => d.x - d.radius) || 0;
        const maxX = d3.max(nodes, d => d.x + d.radius) || width;
        const minY = d3.min(nodes, d => d.y - d.radius) || 0;
        const maxY = d3.max(nodes, d => d.y + d.radius) || height;

        const graphWidth = maxX - minX;
        const graphHeight = maxY - minY;
        const midX = minX + graphWidth / 2;
        const midY = minY + graphHeight / 2;

        // Auto-scale to fit within screen with padding, keeping mobile readable on load
        const padding = isMobile ? 32 : 80;
        const fitScale = Math.max(0.1, Math.min(1.5, Math.min(
            (width - padding) / (graphWidth || 1),
            (height - padding) / (graphHeight || 1)
        )));
        const initialScale = isMobile ? Math.max(fitScale, 0.58) : fitScale;

        const fitTransform = d3.zoomIdentity
            .translate(width / 2 - midX * fitScale, height / 2 - midY * fitScale)
            .scale(fitScale);
        const initialTransform = d3.zoomIdentity
            .translate(width / 2 - midX * initialScale, height / 2 - midY * initialScale)
            .scale(initialScale);

        fitTransformRef.current = fitTransform;

        // Create gradient definitions
        const defs = svg.append("defs");
        
        // Node gradient
        const createGradient = (id, color1, color2) => {
            const gradient = defs.append("linearGradient")
                .attr("id", id)
                .attr("x1", "0%")
                .attr("y1", "0%")
                .attr("x2", "100%")
                .attr("y2", "100%");
            gradient.append("stop").attr("offset", "0%").attr("stop-color", color1);
            gradient.append("stop").attr("offset", "100%").attr("stop-color", color2);
        };

        createGradient("me-grad", "#ff4d4f", "#ff7875");
        createGradient("colleague-grad", "#1890ff", "#69c0ff");
        createGradient("friend-grad", "#52c41a", "#95de64");
        createGradient("recruiter-grad", "#722ed1", "#b37feb");
        createGradient("connector-grad", "#fa8c16", "#ffd591");
        createGradient("company-grad", "#13c2c2", "#87e8e8"); // Teal color for companies
        createGradient("default-grad", "#d9d9d9", "#f5f5f5");

        const getGradient = (group) => {
            if (group === 'me') return "url(#me-grad)";
            if (group === 'Colleague') return "url(#colleague-grad)";
            if (group === 'Friend') return "url(#friend-grad)";
            if (group === 'Recruiter') return "url(#recruiter-grad)";
            if (group === 'Connector') return "url(#connector-grad)";
            if (group === 'Company') return "url(#company-grad)";
            return "url(#default-grad)";
        };

        const link = g.append("g")
            .attr("stroke", "var(--border, #eaeaea)")
            .attr("stroke-opacity", 0.8)
            .selectAll("line")
            .data(links)
            .join("line")
            .attr("stroke-width", 2);

        const node = g.append("g")
            .attr("stroke", "#fff")
            .attr("stroke-width", 2)
            .selectAll("g")
            .data(nodes)
            .join("g")
            .call(drag(simulation))
            .style("cursor", "pointer")
            .on("mouseover", function() { d3.select(this).select("circle").attr("stroke", "#1890ff").attr("stroke-width", 3); })
            .on("mouseout", function() { d3.select(this).select("circle").attr("stroke", "#fff").attr("stroke-width", 2); })
            .on("click", (event, d) => {
                if (event.defaultPrevented) return; // Prevent triggering on drag
                if (d.group === 'Company') {
                    if (d.link) {
                        window.open(d.link, '_blank', 'noopener,noreferrer');
                    } else {
                        addToast(`No careers link available for ${d.name}`, 'info');
                    }
                } else if (d.group !== 'me' && d.group !== 'Connector' && onContactClick) {
                    const fullContact = contacts.find(c => getContactId(c) === d.id);
                    if (fullContact) {
                        onContactClick(fullContact);
                    }
                }
            });

        node.append("circle")
            .attr("r", d => d.radius)
            .attr("fill", d => getGradient(d.group))
            .style("filter", "drop-shadow(0px 4px 6px rgba(0,0,0,0.1))");

        const labels = node.append("text")
            .text(d => d.name || d.id)
            .attr("x", 0)
            .attr("text-anchor", "middle")
            .style("fill", "var(--t1, #111318)")
            .style("font-weight", d => (d.group === 'me' || d.group === 'Company') ? "700" : "600")
            .style("pointer-events", "none")
            .style("paint-order", "stroke")
            .style("stroke", "rgba(255, 255, 255, 0.94)")
            .style("stroke-linejoin", "round");

        const updateLabelSizing = (k) => {
            const targetScreenPx = isMobile ? 14 : 13;
            const fontPx = Math.max(13, Math.min(isMobile ? 30 : 22, targetScreenPx / Math.max(k, 0.35)));
            labels
                .style("font-size", `${fontPx.toFixed(1)}px`)
                .style("stroke-width", `${Math.max(3, fontPx * 0.24).toFixed(1)}px`)
                .attr("y", d => d.radius + fontPx * 1.15);
        };

        const zoom = d3.zoom()
            .scaleExtent([0.15, 4])
            .extent([[0, 0], [width, height]])
            .on("zoom", (event) => {
                g.attr("transform", event.transform);
                updateLabelSizing(event.transform.k);
            });

        zoomBehaviorRef.current = zoom;
        svg.call(zoom);
        svg.call(zoom.transform, initialTransform);
        updateLabelSizing(initialScale);

        // Restart with low alpha to allow drag interactions and organic settling
        simulation.alpha(0.15).restart();

        simulation.on("tick", () => {
            link
                .attr("x1", d => d.source.x)
                .attr("y1", d => d.source.y)
                .attr("x2", d => d.target.x)
                .attr("y2", d => d.target.y);

            node
                .attr("transform", d => `translate(${d.x},${d.y})`);
        });

        function drag(simulation) {
            function dragstarted(event) {
                if (!event.active) simulation.alphaTarget(0.3).restart();
                event.subject.fx = event.subject.x;
                event.subject.fy = event.subject.y;
            }
            function dragged(event) {
                event.subject.fx = event.x;
                event.subject.fy = event.y;
            }
            function dragended(event) {
                if (!event.active) simulation.alphaTarget(0);
                event.subject.fx = null;
                event.subject.fy = null;
            }
            return d3.drag()
                .on("start", dragstarted)
                .on("drag", dragged)
                .on("end", dragended);
        }

    }, [contacts, viewMode, addToast, onContactClick]);

    return (
        <div ref={wrapperRef} className="net-map-card">
            <div className="net-map-switcher" role="group" aria-label="Map grouping mode">
                <button
                    type="button"
                    className={`net-view-btn${viewMode === 'contacts' ? ' is-active' : ''}`}
                    onClick={() => setViewMode('contacts')}
                >
                    Contacts
                </button>
                <button
                    type="button"
                    className={`net-view-btn${viewMode === 'companies' ? ' is-active' : ''}`}
                    onClick={() => setViewMode('companies')}
                >
                    Companies
                </button>
            </div>
            <div className="net-map-zoom-controls" role="group" aria-label="Map zoom controls">
                <button type="button" className="net-map-zoom-btn" onClick={() => handleZoomBy(1.3)} aria-label="Zoom in" title="Zoom in">+</button>
                <button type="button" className="net-map-zoom-btn" onClick={() => handleZoomBy(0.75)} aria-label="Zoom out" title="Zoom out">−</button>
                <button type="button" className="net-map-zoom-btn net-map-zoom-btn--fit" onClick={handleResetZoom} aria-label="Fit entire map" title="Fit entire map">Fit</button>
            </div>
            <svg ref={svgRef} style={{ width: '100%', height: '100%' }}></svg>
        </div>
    );
};

export default NetworkGraph;
